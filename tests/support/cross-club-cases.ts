import type { SupabaseClient } from "@supabase/supabase-js";
import { expect, it } from "vitest";
import {
  type ApiRequest,
  ask,
  ATTACKERS,
  type AttackerKey,
  clientOf,
  expectClubsIntact,
  expectedStatus,
  expectNoTraceOf,
  expectSameAnswerAsUnknown,
  expectUnchangedByNewClub,
} from "./cross-club-attack";
import { readRowsAsService, type Row } from "./direct-session";
import { runWithCleanup } from "./run-with-cleanup";
import { withoutSignatures } from "./signed-urls";
import { describeSupabaseFailure } from "./supabase-retry";
import type { TestClub, TwoClubs } from "./two-clubs";
import type { AppClient } from "./two-clubs-app-client";

/** Los casos que repiten eventos, asistencia, equipos y evaluaciones (#13),
 * y después noticias y configuración del club (#14). */

export type CrossClubRun = {
  readonly service: SupabaseClient;
  readonly clubs: TwoClubs;
  readonly appUrl: string;
  /** Las tablas del dominio que vigila cada ataque. Sin ellas, las del
   * deporte. */
  readonly tables?: readonly string[];
};

/** El deporte del club, que se suma a lo que ya vigila `expectClubsIntact`
 * (socios, grupos, bitácora y avisos). */
const SPORTS_TABLES = [
  "event_cover_uploads",
  "event_series",
  "event_series_groups",
  "events",
  "event_groups",
  "event_rsvps",
  "attendance_records",
  "session_ledger",
  "team_splits",
  "team_split_members",
  "evaluation_categories",
  "member_evaluations",
  "member_evaluation_ratings",
] as const;

/** El entrenamiento de un club (#15), que se suma a lo que ya vigila
 * `expectClubsIntact`. */
export const TRAINING_TABLES = [
  "training_cycles",
  "training_cycle_groups",
  "training_cycle_weeks",
  "training_cycle_days",
  "training_routines",
  "training_routine_items",
  "training_marks",
  "training_member_marks",
  "training_exercises",
] as const;

/** Donde dejan filas las acciones permitidas dentro de A, con las que apuntan
 * a otras por delante. Lo que cuelga de ellas se borra en cascada. */
const SWEPT_TABLES = [
  "notifications",
  "audit_log",
  "events",
  "event_series",
  "event_cover_uploads",
  "member_evaluations",
  "evaluation_categories",
] as const;

/** `clubs` es la raíz: la fila de un club se busca por su `id`. */
const CLUBS_TABLE = "clubs";

/** Las filas de un club en `table`, con la llave de servicio. */
export function readClubRows(
  service: SupabaseClient,
  table: string,
  club: TestClub,
): Promise<readonly Row[]> {
  return readRowsAsService(service, table, {
    column: table === CLUBS_TABLE ? "id" : "club_id",
    value: club.id,
  });
}

type WriteWatcher = <Result>(
  service: SupabaseClient,
  clubs: readonly TestClub[],
  attack: () => Promise<Result>,
) => Promise<Result>;

/** Corre un ataque y afirma que en esos clubes no cambió ni nació ninguna
 * fila de `tables`, tampoco en la bitácora ni en los avisos. */
export function createWriteWatcher(tables: readonly string[]): WriteWatcher {
  return async (service, clubs, attack) => {
    const readAll = () =>
      Promise.all(
        clubs.flatMap((club) =>
          tables.map(async (table) => ({
            club: club.name,
            table,
            rows: await readClubRows(service, table, club),
          })),
        ),
      );
    const before = await readAll();
    const result = await expectClubsIntact(service, clubs, attack);
    expect(await readAll(), "el ataque cambió filas de la base").toEqual(
      before,
    );
    return result;
  };
}

/** El vigilante de las tablas del deporte. */
export const expectNothingWritten = createWriteWatcher(SPORTS_TABLES);

/** Apunta las filas sembradas del club y devuelve cómo borrar las que nazcan
 * después. */
export async function rememberSeededRows(
  service: SupabaseClient,
  club: TestClub,
  tables: readonly string[] = SWEPT_TABLES,
): Promise<() => Promise<void>> {
  const seeded = await Promise.all(
    tables.map(async (table) => ({
      table,
      ids: (await readClubRows(service, table, club)).map(({ id }) => id),
    })),
  );
  return async () => {
    const failures: (string | null)[] = [];
    for (const { table, ids } of seeded) {
      failures.push(
        await describeSupabaseFailure(`borrar lo nuevo de ${table}`, () =>
          service
            .from(table)
            .delete()
            .eq("club_id", club.id)
            .not("id", "in", `(${ids.join(",")})`),
        ),
      );
    }
    expect(failures.filter((failure) => failure !== null)).toEqual([]);
  };
}

/** Un entrenamiento sembrado. `audience` importa al atacar los de B: el que va
 * a todo el club es el que vería un rol de A si faltara mirar el club. */
export async function findTraining(
  service: SupabaseClient,
  club: TestClub,
  wanted: {
    readonly when: "past" | "upcoming";
    readonly audience: "all" | "groups";
  },
): Promise<string> {
  const now = Date.now();
  const found = (await readClubRows(service, "events", club)).find(
    ({ starts_at, audience }) => {
      const when =
        new Date(String(starts_at)).getTime() < now ? "past" : "upcoming";
      return when === wanted.when && audience === wanted.audience;
    },
  );
  if (found === undefined) {
    throw new Error(
      `${club.name} no tiene un entrenamiento ${wanted.when} para ${wanted.audience}`,
    );
  }
  return String(found.id);
}

export type Listing = {
  readonly name: string;
  /** Se lee al correr el test: los ids salen de un `beforeAll`. */
  readonly pathOf: () => string;
  /** Sin él, lo alcanza cualquier cuenta activa. */
  readonly reachableBy?: readonly AttackerKey[];
  /** Quién alcanza la ruta pero no está en la audiencia del evento: 404. */
  readonly hiddenFrom?: readonly AttackerKey[];
  /** Quién lo lee para ver que un club nuevo no lo cambia. Sin él, el Admin;
   * hace falta cuando el Admin está en `hiddenFrom`. */
  readonly witness?: AttackerKey;
};

/** Cada listado, desde cada rol de A y desde fuera, sin nada de B; y sin
 * moverse cuando nace un club vacío. */
export function itListsNothingForeign(
  { service, clubs, appUrl, tables = SPORTS_TABLES }: CrossClubRun,
  listings: readonly Listing[],
): void {
  const { a, b } = clubs;
  const expectUntouched = createWriteWatcher(tables);

  it.each(
    listings.flatMap((listing) =>
      ATTACKERS.map((attacker) => ({ ...listing, ...attacker })),
    ),
  )(
    "GET $name no enseña nada de B al $attacker de A",
    async ({ key, attacker, pathOf, reachableBy, hiddenFrom = [] }) => {
      const path = pathOf();

      const answer = await expectUntouched(service, [b], () =>
        ask(clientOf(appUrl, a, key), { method: "GET", path }),
      );

      expect(answer.status, answer.body).toBe(
        hiddenFrom.includes(key) ? 404 : expectedStatus(key, 200, reachableBy),
      );
      expectNoTraceOf(b, answer, `GET ${path} como ${attacker}`);
    },
  );

  it("un club recién creado no cambia los listados de A", async () => {
    await expectUnchangedByNewClub(
      listings.map(({ pathOf, witness = "admin" }) => ({
        client: withoutSignatures(clientOf(appUrl, a, witness)),
        request: { method: "GET", path: pathOf() },
      })),
    );
  });
}

export type ForeignIdAttack = {
  readonly name: string;
  /** El identificador de B. Se lee al correr el test. */
  readonly foreignId: () => string;
  readonly requestFor: (id: string) => ApiRequest;
  readonly reachableBy?: readonly AttackerKey[];
  /** Cómo se niega a quien alcanza la ruta. `proof` es el texto que sólo sale
   * de la comprobación atacada: sin él, una ruta mal escrita o un cuerpo
   * inválido también responderían igual con los dos identificadores. */
  readonly refusal: { readonly status: number; readonly proof: string };
};

/** Cada ataque, desde cada rol de A y desde fuera: responde lo mismo que con
 * un identificador inventado y no cambia nada en ningún club. */
export function itAnswersAsUnknown(
  { service, clubs, appUrl, tables = SPORTS_TABLES }: CrossClubRun,
  attacks: readonly ForeignIdAttack[],
): void {
  const { a, b } = clubs;
  const expectUntouched = createWriteWatcher(tables);

  it.each(
    attacks.flatMap((attack) =>
      ATTACKERS.map((attacker) => ({ ...attack, ...attacker })),
    ),
  )(
    "$name no distingue lo de B de algo inventado ante el $attacker de A",
    async ({
      key,
      attacker,
      foreignId,
      requestFor,
      reachableBy,
      refusal: { status, proof },
    }) => {
      const answer = await expectUntouched(service, [a, b], () =>
        expectSameAnswerAsUnknown(clientOf(appUrl, a, key), {
          attacker,
          foreign: foreignId(),
          requestFor,
        }),
      );

      const expected = expectedStatus(key, status, reachableBy);
      expect(answer.status, answer.body).toBe(expected);
      if (expected === status) {
        expect(answer.body).toContain(proof);
      }
    },
  );
}

type ClientRequest = {
  readonly client: AppClient;
  readonly request: ApiRequest;
};

/** Cambia una tabla de B y afirma que lo que lee A no se mueve. Lo que lee B
 * sí tiene que cambiar: si no, el cambio no tocaba lo que se está probando. */
export async function expectUnmovedByForeignChange(
  service: SupabaseClient,
  foreignClub: TestClub,
  {
    table,
    change,
    own,
    foreign,
  }: {
    readonly table: string;
    readonly change: Row;
    readonly own: ClientRequest;
    readonly foreign: ClientRequest;
  },
): Promise<void> {
  const read = ({ client, request }: ClientRequest) =>
    ask(withoutSignatures(client), request);
  const originals = await readClubRows(service, table, foreignClub);
  const ownBefore = await read(own);
  const foreignBefore = await read(foreign);
  expect([ownBefore.status, foreignBefore.status]).toEqual([200, 200]);

  await runWithCleanup(
    async () => {
      const failure = await describeSupabaseFailure(`cambiar ${table}`, () =>
        service.from(table).update(change).eq("club_id", foreignClub.id),
      );
      expect(failure).toBeNull();
      expect(await read(foreign)).not.toEqual(foreignBefore);
      expect(await read(own)).toEqual(ownBefore);
    },
    () =>
      describeSupabaseFailure(`devolver ${table}`, () =>
        service.from(table).upsert([...originals]),
      ),
    `No se pudo devolver ${table} a como estaba`,
  );
}
