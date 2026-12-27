import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { withSupabaseRetry } from "./supabase-retry";
import { listBucketFiles, type TestClub } from "./two-clubs";

/** Los ataques a Storage de un socio con su propia sesión y la llave anónima
 * (#18). Cada uno devuelve lo que consiguió: vacío es que todo se negó. */

const SIGNED_URL_SECONDS = 60;
const FILE_LIST_LIMIT = 1_000;
/** Cómo contesta Storage cuando una política niega: o lo dice, o hace como si
 * el archivo no existiera. Otro error (el tipo de archivo, la red) no prueba
 * que esté cerrado. */
const DENIAL_MESSAGES: readonly string[] = [
  "new row violates row-level security policy",
  "Object not found",
];
/** Lo que contesta la dirección pública de un bucket privado. */
const PUBLIC_URL_DENIAL_STATUSES: readonly number[] = [400, 404];
const STOLEN_BODY = Buffer.from("robado", "utf8");

/** La única carpeta donde un socio puede escribir es la suya de aquí: a donde
 * se llevaría lo que robe. La reserva la vacía al devolver al socio. */
export const OWN_FILES_BUCKET = "member-photos";

export type StoredFile = {
  readonly path: string;
  readonly contentType: string;
  /** Storage pone una nueva en cada escritura. */
  readonly version: string;
  readonly sha256: string;
};

type StorageResult = {
  readonly data: unknown;
  readonly error: { readonly message: string } | null;
};

type Attempt = {
  readonly name: string;
  readonly run: () => PromiseLike<StorageResult>;
};

type FileAttack = {
  readonly attacker: SupabaseClient;
  readonly bucket: string;
  readonly file: Pick<StoredFile, "path" | "contentType">;
  /** La carpeta de `OWN_FILES_BUCKET` a la que se lo lleva. */
  readonly ownFolder: string;
};

async function readFile(
  service: SupabaseClient,
  bucket: string,
  path: string,
): Promise<StoredFile> {
  const files = service.storage.from(bucket);
  const [info, body] = await Promise.all([
    withSupabaseRetry(`leer los datos de ${path}`, () => files.info(path)),
    withSupabaseRetry(`descargar ${path}`, () => files.download(path)),
  ]);
  if (info.error || body.error) {
    throw new Error(
      `No se pudo leer ${bucket}/${path}: ${(info.error ?? body.error)?.message}`,
    );
  }
  const { contentType, version } = info.data;
  if (contentType === undefined) {
    throw new Error(`${bucket}/${path} no dice de qué tipo es`);
  }
  const bytes = Buffer.from(await body.data.arrayBuffer());
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  return { path, contentType, version, sha256 };
}

/** Los archivos de un club en un bucket con la llave de servicio, para atacarlos y
 * para comparar cómo quedaron. */
export async function readStoredFiles(
  service: SupabaseClient,
  club: TestClub,
  bucket: string,
): Promise<readonly StoredFile[]> {
  const paths = await listBucketFiles(service, club, bucket);
  return Promise.all(paths.map((path) => readFile(service, bucket, path)));
}

/** Si Storage negó por permiso, y no por otra cosa. */
export function isStorageDenial(error: StorageResult["error"]): boolean {
  return error !== null && DENIAL_MESSAGES.includes(error.message);
}

/** Si el intento salió. `remove` y las listas no fallan al negarse: vuelven
 * vacías. */
async function didSucceed({ name, run }: Attempt): Promise<boolean> {
  const { data, error } = await run();
  if (error === null) {
    return !Array.isArray(data) || data.length > 0;
  }
  if (!isStorageDenial(error)) {
    throw new Error(
      `Storage paró "${name}" por algo que no es el permiso: ${error.message}`,
    );
  }
  return false;
}

/** De uno en uno: van sobre el mismo archivo. */
async function namesOfSuccesses(
  attempts: readonly Attempt[],
): Promise<readonly string[]> {
  const successes: string[] = [];
  for (const attempt of attempts) {
    if (await didSucceed(attempt)) {
      successes.push(attempt.name);
    }
  }
  return successes;
}

/** Si la dirección pública de un archivo lo abre, sin mandar ninguna sesión. */
export async function opensWithoutSession(
  client: SupabaseClient,
  bucket: string,
  path: string,
): Promise<boolean> {
  const { publicUrl } = client.storage.from(bucket).getPublicUrl(path).data;
  const response = await fetch(publicUrl);
  await response.arrayBuffer();
  if (!response.ok && !PUBLIC_URL_DENIAL_STATUSES.includes(response.status)) {
    throw new Error(`${publicUrl} contestó ${response.status}`);
  }
  return response.ok;
}

/** Por dónde consigue quien ataca leer un archivo. */
export async function findOpenReads({
  attacker,
  bucket,
  file: { path },
  ownFolder,
}: FileAttack): Promise<readonly string[]> {
  const files = attacker.storage.from(bucket);
  const opened = await namesOfSuccesses([
    { name: "descargar", run: () => files.download(path) },
    { name: "leer sus datos", run: () => files.info(path) },
    {
      name: "firmar una dirección",
      run: () => files.createSignedUrl(path, SIGNED_URL_SECONDS),
    },
    {
      // El lote no falla: pone la dirección a null en cada archivo negado.
      name: "firmar un lote de direcciones",
      run: async () => {
        const { data, error } = await files.createSignedUrls(
          [path],
          SIGNED_URL_SECONDS,
        );
        const signed = data?.filter(({ signedUrl }) => signedUrl !== null);
        return { data: signed ?? null, error };
      },
    },
    {
      name: "copiar a la carpeta propia",
      run: () =>
        files.copy(path, `${ownFolder}/copia-${path.replaceAll("/", "-")}`, {
          destinationBucket: OWN_FILES_BUCKET,
        }),
    },
  ]);
  const isPublic = await opensWithoutSession(attacker, bucket, path);
  return isPublic ? [...opened, "dirección pública"] : opened;
}

/** Qué consigue escribir quien ataca sobre un archivo o a su lado. Mover y
 * borrar van al final: después ya no habría archivo que atacar. */
export function findOpenWrites({
  attacker,
  bucket,
  file: { path, contentType },
  ownFolder,
}: FileAttack): Promise<readonly string[]> {
  const files = attacker.storage.from(bucket);
  const neighbour = `${path.slice(0, path.lastIndexOf("/"))}/intruso`;
  return namesOfSuccesses([
    {
      name: "sobrescribir",
      run: () => files.upload(path, STOLEN_BODY, { contentType, upsert: true }),
    },
    {
      name: "reemplazar",
      run: () => files.update(path, STOLEN_BODY, { contentType }),
    },
    {
      name: "firmar una subida",
      run: () => files.createSignedUploadUrl(path, { upsert: true }),
    },
    {
      name: "subir un archivo nuevo",
      run: () => files.upload(neighbour, STOLEN_BODY, { contentType }),
    },
    {
      name: "mover a la carpeta propia",
      run: () =>
        files.move(path, `${ownFolder}/robado-${path.replaceAll("/", "-")}`, {
          destinationBucket: OWN_FILES_BUCKET,
        }),
    },
    { name: "borrar", run: () => files.remove([path]) },
  ]);
}

/** La raíz y cada carpeta que lleva a un archivo. */
function foldersTo(path: string): readonly string[] {
  const parents = path.split("/").slice(0, -1);
  return [
    "",
    ...parents.map((_, index) => parents.slice(0, index + 1).join("/")),
  ];
}

/** Lo que quien ataca ve al listar la raíz y las carpetas de `paths`, como
 * rutas desde la raíz del bucket. */
export async function listVisibleEntries(
  client: SupabaseClient,
  bucket: string,
  paths: readonly string[],
): Promise<readonly string[]> {
  const folders = [...new Set(paths.flatMap(foldersTo))];
  const listed = await Promise.all(
    folders.map(async (folder) => {
      const { data, error } = await client.storage
        .from(bucket)
        .list(folder, { limit: FILE_LIST_LIMIT });
      if (error) {
        throw new Error(
          `No se pudo listar ${bucket}/${folder}: ${error.message}`,
        );
      }
      return data.map(({ name }) =>
        folder === "" ? name : `${folder}/${name}`,
      );
    }),
  );
  return listed.flat();
}
