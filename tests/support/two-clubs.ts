import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import sharp from "sharp";
import { readClubTables } from "./club-tables";
import { runWithCleanup } from "./run-with-cleanup";
import { describeSupabaseFailure, withSupabaseRetry } from "./supabase-retry";
import {
  describeFailure,
  LEASE_TTL_MS,
  leasePooledMember,
  type MemberLease,
  type PooledMember,
  type TestMemberPool,
} from "./test-member-pool";
import {
  buildClubDataset,
  CLUB_MEMBERS,
  type ClubDataset,
  type ClubMemberKey,
  type ClubMemberRole,
  clubNameOf,
  PDF,
  SEED_ORDER,
  type SeedFile,
} from "./two-clubs-dataset";

/**
 * Los dos clubes de prueba de la suite de aislamiento (#9, RF-1 del PRD de
 * V1): se crean en cada corrida con un slug propio y se borran al terminar.
 * Nunca tocan el club que siembran las migraciones.
 */

/** Las plazas de la suite en la reserva de socios. Una corrida usa diez. */
const POOL_NAMESPACE = "isolation";
const CLUBS_TABLE = "clubs";
const DIRECTORY_EMAIL_SENDS_TABLE = "directory_email_sends";
/** Los nombres que el alta de un club siembra sola (`clubs_seed_default_*`). */
const TABLES_WITH_DEFAULT_NAMES = [
  "club_position_names",
  "evaluation_categories",
] as const;
const SLUG_PREFIX = "isolation-";
/** Sólo lo que crea este arnés: de esta expresión depende que la limpieza no
 * pueda borrar nunca un club de verdad. */
const TEST_CLUB_SLUG = /^isolation-[0-9a-f]{8}-[ab]$/;
/** Pasado el arrendamiento de sus socios, la corrida que lo creó está muerta. */
const STALE_CLUB_AGE_MS = LEASE_TTL_MS;
const FILE_LIST_LIMIT = 1_000;

export type ClubKey = "a" | "b";
/** Tamaños distintos: un total que sume los dos clubes se nota. */
const CLUB_SIZES: Readonly<Record<ClubKey, number>> = { a: 1, b: 2 };

/** Los buckets con archivos de un club y la carpeta en la que los guardan.
 * Los de `member-photos` van por socio y los vacía la reserva. */
const CLUB_FOLDERS: readonly {
  readonly bucket: string;
  readonly folderOf: (clubId: string) => string;
}[] = [
  { bucket: "club-logos", folderOf: (clubId) => clubId },
  { bucket: "event-covers", folderOf: (clubId) => clubId },
  { bucket: "news-attachments", folderOf: (clubId) => clubId },
  {
    bucket: "training-exercise-images",
    folderOf: (clubId) => `club/${clubId}`,
  },
];

export type TestClubMember = {
  readonly userId: string;
  readonly email: string;
  /** Para abrir una sesión directa a la base con `createRlsClient`. */
  readonly password: string;
  readonly role: ClubMemberRole;
  readonly isActive: boolean;
  /** La cabecera `Cookie` con su sesión abierta. */
  readonly cookieHeader: string;
};

export type TestClub = {
  readonly id: string;
  readonly slug: string;
  readonly name: string;
  /** Está en todo texto visible del club y en ningún otro sitio: si aparece
   * en una respuesta al otro club, es una fuga. */
  readonly marker: string;
  readonly members: Readonly<Record<ClubMemberKey, TestClubMember>>;
};

export type TwoClubs = {
  readonly runId: string;
  readonly a: TestClub;
  readonly b: TestClub;
};

export type TwoClubsDependencies = {
  readonly client: SupabaseClient;
  readonly pool: TestMemberPool;
  readonly runId: string;
  readonly now: () => Date;
  /** Abre la sesión de un socio y devuelve su cabecera `Cookie`. */
  readonly openSession: (member: PooledMember) => Promise<string>;
  /** Cómo borrar de `directory_email_sends`, o `null` si no se puede: la
   * llave de servicio no tiene permiso, y una fila que no se borra deja al
   * club sin poder borrarse. Sin forma de borrarla, no se siembra. */
  readonly directoryEmailSends: {
    readonly remove: (clubIds: readonly string[]) => Promise<void>;
  } | null;
};

export type SeededTwoClubs = {
  readonly clubs: TwoClubs;
  /** Borra los dos clubes y devuelve los socios a la reserva. Lo intenta todo
   * y devuelve lo que falló, o `null`. */
  readonly remove: () => Promise<string | null>;
};

export function testClubSlug(runId: string, key: ClubKey): string {
  return `${SLUG_PREFIX}${runId}-${key}`;
}

function joinFailures(failures: readonly (string | null)[]): string | null {
  const real = failures.filter((failure) => failure !== null);
  return real.length === 0 ? null : real.join("; ");
}

async function assertSupabaseSucceeds(
  operation: string,
  call: Parameters<typeof describeSupabaseFailure>[1],
): Promise<void> {
  const failure = await describeSupabaseFailure(operation, call);
  if (failure !== null) {
    throw new Error(`No se pudo ${operation}: ${failure}`);
  }
}

async function bodyOf(
  contentType: SeedFile["contentType"],
  marker: string,
): Promise<Buffer> {
  if (contentType === PDF) {
    return Buffer.from(`%PDF-1.4\n% ${marker}\n`, "utf8");
  }
  return sharp({
    create: { width: 1, height: 1, channels: 3, background: "#1c6ea4" },
  })
    .webp()
    .toBuffer();
}

/** De uno en uno: si uno falla, ninguno sigue subiendo mientras la limpieza
 * borra. */
async function uploadFiles(
  client: SupabaseClient,
  files: readonly SeedFile[],
  marker: string,
): Promise<void> {
  for (const { bucket, path, contentType } of files) {
    const body = await bodyOf(contentType, marker);
    await assertSupabaseSucceeds(`subir ${bucket}/${path}`, () =>
      client.storage.from(bucket).upload(path, body, { contentType }),
    );
  }
}

/** Los nombres de serie también son textos visibles: llevan el marcador. */
async function markDefaultNames(
  client: SupabaseClient,
  clubId: string,
  marker: string,
): Promise<void> {
  for (const table of TABLES_WITH_DEFAULT_NAMES) {
    const { data, error } = await withSupabaseRetry(
      `leer los nombres de serie de ${table}`,
      () => client.from(table).select("*").eq("club_id", clubId),
    );
    if (error) {
      throw new Error(`No se pudo leer ${table}: ${error.message}`);
    }
    const marked = (data as { name: string }[])
      .filter(({ name }) => !name.includes(marker))
      .map((row) => ({ ...row, name: `${row.name} ${marker}` }));
    if (marked.length > 0) {
      await assertSupabaseSucceeds(`renombrar ${table}`, () =>
        client.from(table).upsert(marked),
      );
    }
  }
}

async function insertDataset(
  { client, directoryEmailSends }: TwoClubsDependencies,
  dataset: ClubDataset,
): Promise<void> {
  await assertSupabaseSucceeds("crear un club de prueba", () =>
    client.from(CLUBS_TABLE).insert(dataset.club),
  );
  for (const table of SEED_ORDER) {
    if (table === DIRECTORY_EMAIL_SENDS_TABLE && directoryEmailSends === null) {
      continue;
    }
    await assertSupabaseSucceeds(`sembrar ${table}`, () =>
      client.from(table).insert([...dataset.rows[table]]),
    );
  }
}

type PlannedClub = {
  readonly key: ClubKey;
  readonly id: string;
  readonly slug: string;
  readonly marker: string;
};

function planClub(runId: string, key: ClubKey): PlannedClub {
  return {
    key,
    id: randomUUID(),
    slug: testClubSlug(runId, key),
    marker: `club-${key}-${runId}`,
  };
}

/** Arrienda a los socios de un club y les abre sesión. Apunta cada
 * arrendamiento en cuanto lo tiene, para que se devuelva aunque falle el
 * siguiente. */
async function leaseClubMembers(
  deps: TwoClubsDependencies,
  onLease: (lease: MemberLease) => void,
): Promise<TestClub["members"]> {
  const members: [ClubMemberKey, TestClubMember][] = [];
  for (const { key, role, isActive } of CLUB_MEMBERS) {
    const lease = await leasePooledMember(deps.pool, POOL_NAMESPACE);
    onLease(lease);
    const { id, email, password } = lease.member;
    const cookieHeader = await deps.openSession(lease.member);
    members.push([
      key,
      { userId: id, email, password, role, isActive, cookieHeader },
    ]);
  }
  return Object.fromEntries(members) as TestClub["members"];
}

async function seedClub(
  deps: TwoClubsDependencies,
  plan: PlannedClub,
  members: TestClub["members"],
): Promise<TestClub> {
  const { id, slug, marker } = plan;
  const dataset = buildClubDataset({
    clubId: id,
    slug,
    marker,
    size: CLUB_SIZES[plan.key],
    members,
    now: deps.now(),
  });
  await insertDataset(deps, dataset);
  await markDefaultNames(deps.client, id, marker);
  await uploadFiles(deps.client, dataset.files, marker);
  return { id, slug, name: clubNameOf(marker), marker, members };
}

/** Siembra los dos clubes. Si algo falla a mitad, deshace lo que llevaba y
 * lanza el fallo de la siembra. */
export async function seedTwoClubs(
  deps: TwoClubsDependencies,
): Promise<SeededTwoClubs> {
  const plans = { a: planClub(deps.runId, "a"), b: planClub(deps.runId, "b") };
  const leases: MemberLease[] = [];

  async function remove(): Promise<string | null> {
    // Los clubes antes que los socios: un evento o una noticia suya impediría
    // borrar la ficha de quien los escribió.
    const clubsFailure = await deleteClubs(deps, [plans.a.id, plans.b.id]);
    const memberFailures = await Promise.all(
      leases.map((lease) => lease.returnToPool()),
    );
    return joinFailures([clubsFailure, ...memberFailures]);
  }

  async function seedPlanned(plan: PlannedClub): Promise<TestClub> {
    const members = await leaseClubMembers(deps, (lease) => leases.push(lease));
    return seedClub(deps, plan, members);
  }

  try {
    const a = await seedPlanned(plans.a);
    const b = await seedPlanned(plans.b);
    return { clubs: { runId: deps.runId, a, b }, remove };
  } catch (seedFailure) {
    const cleanupFailure = await remove();
    if (cleanupFailure !== null) {
      console.error(
        `No se pudo limpiar tras una siembra fallida: ${cleanupFailure}`,
      );
    }
    throw seedFailure;
  }
}

/** Todos los archivos bajo `folder`: Storage sólo lista un nivel, y una
 * entrada sin `id` es una carpeta. */
async function listFilesUnder(
  client: SupabaseClient,
  bucket: string,
  folder: string,
): Promise<readonly string[]> {
  const { data, error } = await withSupabaseRetry(
    `listar ${bucket}/${folder}`,
    () => client.storage.from(bucket).list(folder, { limit: FILE_LIST_LIMIT }),
  );
  if (error) {
    throw new Error(`No se pudo listar ${bucket}/${folder}: ${error.message}`);
  }
  const nested = await Promise.all(
    data.map(async (entry) => {
      const path = `${folder}/${entry.name}`;
      return entry.id === null ? listFilesUnder(client, bucket, path) : [path];
    }),
  );
  return nested.flat();
}

const MEMBER_PHOTOS_BUCKET = "member-photos";

/** Las rutas de los archivos de un club en un bucket. */
export async function listBucketFiles(
  client: SupabaseClient,
  club: TestClub,
  bucket: string,
): Promise<readonly string[]> {
  const folders =
    bucket === MEMBER_PHOTOS_BUCKET
      ? Object.values(club.members).map(({ userId }) => userId)
      : CLUB_FOLDERS.filter((known) => known.bucket === bucket).map(
          ({ folderOf }) => folderOf(club.id),
        );
  if (folders.length === 0) {
    throw new Error(
      `No sé dónde guarda ${bucket} los archivos de un club: añádelo a CLUB_FOLDERS y a la siembra`,
    );
  }
  const paths = await Promise.all(
    folders.map((folder) => listFilesUnder(client, bucket, folder)),
  );
  return paths.flat().sort();
}

/** Los archivos de un club en todos los buckets, como `bucket/ruta`. */
export async function listClubFiles(
  client: SupabaseClient,
  clubId: string,
): Promise<readonly string[]> {
  const found = await Promise.all(
    CLUB_FOLDERS.map(async ({ bucket, folderOf }) => {
      const paths = await listFilesUnder(client, bucket, folderOf(clubId));
      return paths.map((path) => `${bucket}/${path}`);
    }),
  );
  return found.flat();
}

async function removeClubFiles(
  client: SupabaseClient,
  clubId: string,
): Promise<void> {
  for (const { bucket, folderOf } of CLUB_FOLDERS) {
    const paths = await listFilesUnder(client, bucket, folderOf(clubId));
    if (paths.length > 0) {
      await assertSupabaseSucceeds(`borrar archivos de ${bucket}`, () =>
        client.storage.from(bucket).remove([...paths]),
      );
    }
  }
}

async function removeClubRows(
  { client, directoryEmailSends }: TwoClubsDependencies,
  clubIds: readonly string[],
): Promise<string | null> {
  const failures: (string | null)[] = [];
  for (const table of [...SEED_ORDER].reverse()) {
    if (table === DIRECTORY_EMAIL_SENDS_TABLE) {
      failures.push(
        await describeFailure(
          async () => await directoryEmailSends?.remove(clubIds),
        ),
      );
      continue;
    }
    const failure = await describeSupabaseFailure(`vaciar ${table}`, () =>
      client
        .from(table)
        .delete()
        .in("club_id", [...clubIds]),
    );
    failures.push(failure === null ? null : `${table}: ${failure}`);
  }
  return joinFailures(failures);
}

/** Borra clubes de prueba con todo lo suyo. No se para en el primer fallo, y
 * los devuelve todos. */
async function deleteClubs(
  deps: TwoClubsDependencies,
  clubIds: readonly string[],
): Promise<string | null> {
  const { client } = deps;
  const filesFailures = await Promise.all(
    clubIds.map((id) => describeFailure(() => removeClubFiles(client, id))),
  );
  const rowsFailure = await removeClubRows(deps, clubIds);
  const clubsFailure = await describeSupabaseFailure("borrar los clubes", () =>
    client
      .from(CLUBS_TABLE)
      .delete()
      .in("id", [...clubIds]),
  );
  return joinFailures([...filesFailures, rowsFailure, clubsFailure]);
}

/** Pasa por `run` con un club más en la base, recién creado: sin socios ni más
 * datos que los que siembra su alta. Lo borra al terminar, aunque `run` falle. */
export async function withEmptyTestClub<Result>(
  deps: TwoClubsDependencies,
  run: () => Promise<Result>,
): Promise<Result> {
  const club = planClub(deps.runId, "b");
  await assertSupabaseSucceeds("crear un club vacío", () =>
    deps.client
      .from(CLUBS_TABLE)
      .insert({ id: club.id, slug: club.slug, name: clubNameOf(club.marker) }),
  );
  return runWithCleanup(
    run,
    () => deleteClubs(deps, [club.id]),
    `No se pudo borrar el club vacío ${club.slug}`,
  );
}

/** Borra los clubes de prueba que dejó una corrida muerta. */
export async function deleteStaleTestClubs(
  deps: TwoClubsDependencies,
): Promise<void> {
  const cutoff = new Date(deps.now().getTime() - STALE_CLUB_AGE_MS);
  const { data, error } = await withSupabaseRetry(
    "buscar clubes de prueba viejos",
    () =>
      deps.client
        .from(CLUBS_TABLE)
        .select("id, slug")
        .like("slug", `${SLUG_PREFIX}%`)
        .lt("created_at", cutoff.toISOString()),
  );
  if (error) {
    throw new Error(
      `No se pudo buscar clubes de prueba viejos: ${error.message}`,
    );
  }
  const staleIds = (data as { id: string; slug: string }[])
    .filter(({ slug }) => TEST_CLUB_SLUG.test(slug))
    .map(({ id }) => id);
  if (staleIds.length === 0) {
    return;
  }
  const failure = await deleteClubs(deps, staleIds);
  if (failure !== null) {
    throw new Error(
      `No se pudo borrar clubes de prueba de una corrida muerta: ${failure}`,
    );
  }
}

export type ClubRowCounts = Readonly<Record<string, number>>;

/** Cuántas filas tiene el club en cada tabla con `club_id`. */
export async function countClubRows(
  client: SupabaseClient,
  clubId: string,
): Promise<ClubRowCounts> {
  const counts = await Promise.all(
    readClubTables().map(async (table) => {
      const { count, error } = await withSupabaseRetry(`contar ${table}`, () =>
        client
          .from(table)
          .select("*", { count: "exact", head: true })
          .eq("club_id", clubId),
      );
      // Con `head` el error llega sin cuerpo: sin cuenta es que algo falló,
      // aunque `error` venga vacío.
      if (error || count === null) {
        throw new Error(
          `No se pudo contar ${table}: ${error?.message ?? "sin cuenta"}`,
        );
      }
      return [table, count] as const;
    }),
  );
  return Object.fromEntries(counts);
}
