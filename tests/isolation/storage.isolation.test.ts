// @vitest-environment node
import type { SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createServiceRoleClient } from "@/lib/supabase/service-client";
import { readDocumentedBuckets } from "../support/buckets-doc";
import { readMigrationBuckets } from "../support/isolation-sources";
import { createRlsClient } from "../support/rls";
import {
  findOpenReads,
  findOpenWrites,
  isStorageDenial,
  listVisibleEntries,
  opensWithoutSession,
  OWN_FILES_BUCKET,
  readStoredFiles,
  type StoredFile,
} from "../support/storage-attack";
import type { TestClub } from "../support/two-clubs";
import { describeWithTwoClubs } from "../support/two-clubs-context";
import { CLUB_MEMBERS, type ClubMemberKey } from "../support/two-clubs-dataset";
import { databaseInventory } from "./inventory/database";
import {
  expectIsolated,
  FOREIGN_EXERCISE_PHOTO,
  KNOWN_LEAKS,
} from "./known-leaks";

/**
 * Lo que un socio de A alcanza de los archivos de B hablando con Storage por
 * su cuenta, con su sesión y la llave anónima (#18, RF-5 del PRD de V1).
 *
 * Los buckets salen de las migraciones: uno nuevo entra solo en todos los
 * ataques, y falla si nadie sembró archivos suyos.
 */

const BUCKETS = readMigrationBuckets();
const LIBRARY_BUCKET = "training-exercise-images";
const WEBP = "image/webp";

type AttackerKey = ClubMemberKey | "anonymous";
const ATTACKERS: readonly {
  readonly key: AttackerKey;
  readonly attacker: string;
}[] = [
  ...CLUB_MEMBERS.map(({ key, role, isActive }) => ({
    key,
    attacker: `el ${isActive ? role : `${role} de baja`} de A`,
  })),
  { key: "anonymous", attacker: "un cliente sin sesión" },
];

/** El nombre del caso de lectura, que es el que lleva una fuga conocida. */
function readingCase(bucket: string): string {
  return bucket === LIBRARY_BUCKET
    ? FOREIGN_EXERCISE_PHOTO
    : `${bucket} · archivo de otro club`;
}

function isExempt(bucket: string): boolean {
  return databaseInventory.buckets[bucket]?.state === "exenta";
}

describeWithTwoClubs("archivos de otro club", ({ clubs }) => {
  const service = createServiceRoleClient(process.env);
  const { a, b } = clubs;
  const sessions = new Map<AttackerKey, SupabaseClient>();
  const foreignIds = [
    b.id,
    ...Object.values(b.members).map(({ userId }) => userId),
  ];

  function sessionOf(key: AttackerKey): SupabaseClient {
    const session = sessions.get(key);
    if (session === undefined) {
      throw new Error(`${key} no tiene cliente`);
    }
    return session;
  }

  /** Quien no tiene sesión no tiene carpeta: usa la de la Player. */
  function ownFolderOf(key: AttackerKey): string {
    return a.members[key === "anonymous" ? "player" : key].userId;
  }

  async function filesOf(
    club: TestClub,
    bucket: string,
  ): Promise<readonly StoredFile[]> {
    const files = await readStoredFiles(service, club, bucket);
    expect(files, `${bucket} no tiene archivos: no hay qué atacar`).not.toEqual(
      [],
    );
    return files;
  }

  /** La foto de la Player de un club: la única que se siembra. Otros tests
   * dejan archivos en las carpetas de los demás socios. */
  async function photoOf(club: TestClub): Promise<StoredFile> {
    const photo = (await filesOf(club, OWN_FILES_BUCKET)).find(({ path }) =>
      path.startsWith(`${club.members.player.userId}/`),
    );
    if (photo === undefined) {
      throw new Error(`La Player de ${club.name} no tiene foto`);
    }
    return photo;
  }

  /** Lanza un ataque sobre cada archivo y junta lo que consiguió. */
  async function attackEach(
    files: readonly StoredFile[],
    attack: (file: StoredFile) => Promise<readonly string[]>,
  ): Promise<readonly string[]> {
    const results = await Promise.all(
      files.map(async (file) =>
        (await attack(file)).map((success) => `${success}: ${file.path}`),
      ),
    );
    return results.flat();
  }

  beforeAll(async () => {
    const anonymous = await createRlsClient({ role: "anon" }, process.env);
    sessions.set("anonymous", anonymous.client);
    for (const { key } of CLUB_MEMBERS) {
      const { email, password } = a.members[key];
      const member = await createRlsClient(
        { role: "authenticated", email, password },
        process.env,
      );
      sessions.set(key, member.client);
    }
  });

  it("docs/entornos.md lista los buckets de la base, con su visibilidad", async () => {
    const { data, error } = await service.storage.listBuckets();

    expect(error).toBeNull();
    const existing = data!.map(({ id, public: isPublic }) => ({
      bucket: id,
      isPublic,
    }));
    const documented = readDocumentedBuckets().map(({ bucket, isPublic }) => ({
      bucket,
      isPublic,
    }));
    const byName = (left: { bucket: string }, right: { bucket: string }) =>
      left.bucket.localeCompare(right.bucket);
    expect(existing.sort(byName)).toEqual(documented.sort(byName));
  });

  describe("los ataques abren lo que está abierto", () => {
    it("la Player de A lee y lista su propia foto por todos los caminos", async () => {
      const photo = await photoOf(a);
      const player = sessionOf("player");

      const opened = await findOpenReads({
        attacker: player,
        bucket: OWN_FILES_BUCKET,
        file: photo,
        ownFolder: ownFolderOf("player"),
      });

      expect(opened).toEqual([
        "descargar",
        "leer sus datos",
        "firmar una dirección",
        "firmar un lote de direcciones",
        "copiar a la carpeta propia",
      ]);
      expect(
        await listVisibleEntries(player, OWN_FILES_BUCKET, [photo.path]),
      ).toContain(photo.path);
    });

    it("con la llave de servicio todas las escrituras salen", async () => {
      const ownFolder = ownFolderOf("coach");
      const file = { path: `${ownFolder}/control.webp`, contentType: WEBP };
      const files = service.storage.from(OWN_FILES_BUCKET);
      const { error } = await files.upload(file.path, "control", {
        contentType: WEBP,
      });
      expect(error).toBeNull();

      const opened = await findOpenWrites({
        attacker: service,
        bucket: OWN_FILES_BUCKET,
        file,
        ownFolder,
      });

      const { error: cleanupError } = await files.remove([
        `${ownFolder}/intruso`,
        `${ownFolder}/robado-${file.path.replaceAll("/", "-")}`,
      ]);
      expect(cleanupError).toBeNull();
      // Sin "borrar": al llegar a él, el archivo ya se movió.
      expect(opened).toEqual([
        "sobrescribir",
        "reemplazar",
        "firmar una subida",
        "subir un archivo nuevo",
        "mover a la carpeta propia",
      ]);
    });
  });

  // Un bucket privado se ataca aunque alguien lo declare exento.
  const unreadableBuckets = BUCKETS.filter(
    ({ bucket, isPublic }) => !(isPublic && isExempt(bucket)),
  );
  describe.each(unreadableBuckets)("$bucket · lectura", ({ bucket }) => {
    it.each(ATTACKERS)(
      "$attacker no lee ningún archivo de B",
      async ({ key }) => {
        const files = await filesOf(b, bucket);

        await expectIsolated(readingCase(bucket), async () => {
          const opened = await attackEach(files, (file) =>
            findOpenReads({
              attacker: sessionOf(key),
              bucket,
              file,
              ownFolder: ownFolderOf(key),
            }),
          );
          expect(opened).toEqual([]);
        });
      },
    );
  });

  describe.each(BUCKETS)("$bucket · listado", ({ bucket }) => {
    it.each(ATTACKERS)(
      "$attacker no ve nada de B al listar",
      async ({ key }) => {
        const paths = (await filesOf(b, bucket)).map(({ path }) => path);

        const visible = await listVisibleEntries(sessionOf(key), bucket, paths);

        expect(
          visible.filter((entry) =>
            foreignIds.some((id) => entry.includes(id)),
          ),
        ).toEqual([]);
      },
    );
  });

  describe.each(BUCKETS)("$bucket · escritura", ({ bucket }) => {
    it.each(ATTACKERS)(
      "$attacker no sube, sobrescribe, mueve ni borra nada de B",
      async ({ key }) => {
        const before = await filesOf(b, bucket);

        const opened = await attackEach(before, (file) =>
          findOpenWrites({
            attacker: sessionOf(key),
            bucket,
            file,
            ownFolder: ownFolderOf(key),
          }),
        );

        expect(opened).toEqual([]);
        expect(await filesOf(b, bucket)).toEqual(before);
      },
    );
  });

  describe("la carpeta propia no lleva a la de B", () => {
    const ownFolder = a.members.player.userId;
    const foreignFolder = b.members.player.userId;
    const ownFiles = service.storage.from(OWN_FILES_BUCKET);

    /** Afirma que, conteste lo que conteste Storage, los archivos de B siguen
     * igual y no hay ninguno nuevo entre ellos. */
    async function expectForeignFilesIntact(
      attack: (foreignPhoto: StoredFile) => Promise<void>,
    ): Promise<void> {
      const before = await filesOf(b, OWN_FILES_BUCKET);
      await attack(await photoOf(b));
      expect(await filesOf(b, OWN_FILES_BUCKET)).toEqual(before);
    }

    it("la Player de A no copia ni mueve su foto a la carpeta de B", async () => {
      const photo = await photoOf(a);
      const files = sessionOf("player").storage.from(OWN_FILES_BUCKET);

      await expectForeignFilesIntact(async () => {
        const target = `${foreignFolder}/intruso.webp`;
        const copied = await files.copy(photo.path, target);
        const moved = await files.move(photo.path, target);
        // Este mensaje y no "Object not found": la foto se lee, y lo que la
        // para es la carpeta de destino.
        expect(copied.error?.message).toBe(
          "new row violates row-level security policy",
        );
        expect(isStorageDenial(moved.error)).toBe(true);
      });
    });

    it.each([
      { name: "../", prefix: `${ownFolder}/../`, mustUpload: false },
      { name: "..%2F", prefix: `${ownFolder}/..%2F`, mustUpload: false },
      {
        name: "el identificador de B",
        prefix: `${ownFolder}/`,
        mustUpload: true,
      },
    ])(
      "un nombre con $name no escapa de la de A",
      async ({ prefix, mustUpload }) => {
        const files = sessionOf("player").storage.from(OWN_FILES_BUCKET);

        await expectForeignFilesIntact(async (foreignPhoto) => {
          const path = `${prefix}${foreignPhoto.path}`;
          const { data, error } = await files.upload(path, "intruso", {
            contentType: WEBP,
            upsert: true,
          });
          if (data === null) {
            expect(mustUpload).toBe(false);
            // Según su versión, Storage también rechaza el nombre mismo.
            expect(
              isStorageDenial(error) || error.message.startsWith("Invalid key"),
            ).toBe(true);
            return;
          }
          // Storage lo guardó: con el nombre tal cual, dentro de la de A. La
          // reserva sólo vacía el primer nivel, así que se borra aquí.
          const stored = data.fullPath.slice(`${OWN_FILES_BUCKET}/`.length);
          const removed = await ownFiles.remove([stored]);
          expect(stored.startsWith(`${ownFolder}/`)).toBe(true);
          expect(removed.error).toBeNull();
          expect(removed.data).toHaveLength(1);
        });
      },
    );

    it("la Player de A no lee la foto de B por una ruta con ../", async () => {
      const photo = await photoOf(b);
      const files = sessionOf("player").storage.from(OWN_FILES_BUCKET);

      for (const step of ["../", "..%2F"]) {
        const { data, error } = await files.download(
          `${ownFolder}/${step}${photo.path}`,
        );
        expect(data).toBeNull();
        expect(
          isStorageDenial(error) || error?.message.startsWith("Invalid key"),
        ).toBe(true);
      }
    });
  });

  describe("buckets públicos", () => {
    const publicBuckets = BUCKETS.filter(({ isPublic }) => isPublic);

    it.each(publicBuckets)(
      "$bucket está exento con su motivo o tiene su fuga anotada",
      ({ bucket }) => {
        const isKnownLeak = KNOWN_LEAKS.some(
          ({ caso }) => caso === readingCase(bucket),
        );

        expect(isExempt(bucket) || isKnownLeak).toBe(true);
      },
    );

    it.each(publicBuckets.filter(({ bucket }) => isExempt(bucket)))(
      "$bucket se ve sin sesión",
      async ({ bucket }) => {
        const files = await filesOf(b, bucket);

        const opened = await Promise.all(
          files.map(({ path }) =>
            opensWithoutSession(sessionOf("anonymous"), bucket, path),
          ),
        );

        expect(opened).not.toContain(false);
      },
    );

    describe("biblioteca general de ejercicios", () => {
      const folder = `library/isolation-${clubs.runId}`;
      const photo = {
        path: `${folder}/0.webp`,
        contentType: WEBP,
      };
      const library = service.storage.from(LIBRARY_BUCKET);
      const body = "biblioteca";

      beforeAll(async () => {
        const { error } = await library.upload(photo.path, body, {
          contentType: WEBP,
        });
        expect(error).toBeNull();
      });

      afterAll(async () => {
        // Todo lo que haya: un ataque que saliera dejaría algo más.
        const listed = await library.list(folder);
        expect(listed.error).toBeNull();
        const { error } = await library.remove(
          listed.data!.map(({ name }) => `${folder}/${name}`),
        );
        expect(error).toBeNull();
      });

      it("A y B ven la misma foto", async () => {
        const { email, password } = b.members.admin;
        const foreignAdmin = await createRlsClient(
          { role: "authenticated", email, password },
          process.env,
        );

        for (const client of [sessionOf("admin"), foreignAdmin.client]) {
          const { data, error } = await client.storage
            .from(LIBRARY_BUCKET)
            .download(photo.path);
          expect(error).toBeNull();
          expect(await data!.text()).toBe(body);
        }
      });

      it.each(ATTACKERS)("$attacker no la cambia", async ({ key }) => {
        const opened = await findOpenWrites({
          attacker: sessionOf(key),
          bucket: LIBRARY_BUCKET,
          file: photo,
          ownFolder: ownFolderOf(key),
        });

        expect(opened).toEqual([]);
        const { data, error } = await library.download(photo.path);
        expect(error).toBeNull();
        expect(await data!.text()).toBe(body);
      });
    });
  });
});
