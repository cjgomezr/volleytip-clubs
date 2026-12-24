// @vitest-environment node
import type { SupabaseClient } from "@supabase/supabase-js";
import sharp from "sharp";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { createServiceRoleClient } from "@/lib/supabase/service-client";
import {
  ACTIVE_ATTACKERS,
  ATTACKERS,
  type ApiAnswer,
  type ApiRequest,
  ask,
  type AttackerKey,
  clientOf,
  dataOf,
  expectNoTraceOf,
  expectSameAnswerAsUnknown,
  findSeededId,
} from "../support/cross-club-attack";
import {
  createWriteWatcher,
  type ForeignIdAttack,
  itAnswersAsUnknown,
  itListsNothingForeign,
  readClubRows,
  rememberSeededRows,
} from "../support/cross-club-cases";
import type { Row } from "../support/direct-session";
import { describeSupabaseFailure } from "../support/supabase-retry";
import { listClubFiles, type TestClub } from "../support/two-clubs";
import { describeWithTwoClubs } from "../support/two-clubs-context";

/** Las noticias de B, atacadas por la API desde cada rol de A (#14). */

const NEWS = "/api/v1/news";
const PUBLISH = `${NEWS}/publish`;
const UPLOADS = `${PUBLISH}/uploads`;
const IMAGES = `${NEWS}/images`;
const NEWS_BUCKET = "news-attachments";

/** Coach y Player reciben 403 en la frontera de `news/publish`. */
const PUBLISHERS: readonly AttackerKey[] = ["admin", "committee"];
/** Fijar es sólo del Admin, y una noticia ajena sólo la gestiona él: al
 * Committee se lo niega el dominio con el mismo 403. */
const ADMIN_ONLY: readonly AttackerKey[] = ["admin"];
/** La noticia sembrada de A va a un grupo. La leen su autor (el Coach) y la
 * Player, que está en el grupo; para el resto no existe. */
const OUTSIDE_AUDIENCE: readonly AttackerKey[] = ["admin", "committee"];
const READERS: readonly AttackerKey[] = ["coach", "player"];

/** Las noticias de un club, además de lo que ya vigila cada ataque (socios,
 * grupos, bitácora y avisos). */
const NEWS_TABLES = [
  "news_posts",
  "news_post_groups",
  "news_post_attachments",
  "news_inline_images",
  "news_cover_uploads",
] as const;

const POST_NOT_FOUND = { status: 404, proof: "No existe esa publicación." };
const DRAFT = {
  category: "news",
  title: "Noticia nueva",
  body: "Cuerpo nuevo",
  audience: { kind: "club" },
};
const EDIT = { ...DRAFT, expectedEditedAt: null };
const PDF = new TextEncoder().encode(
  "%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n",
);

async function createImage(): Promise<Uint8Array<ArrayBuffer>> {
  const image = sharp({
    create: { width: 8, height: 8, channels: 3, background: "#1c6ea4" },
  });
  return new Uint8Array(await image.png().toBuffer());
}

async function expectSupabaseSuccess(
  operation: string,
  call: Parameters<typeof describeSupabaseFailure>[1],
): Promise<void> {
  expect(await describeSupabaseFailure(operation, call)).toBeNull();
}

/** La noticia del club que va a todos: es la que vería un rol de A si
 * faltara mirar el club. */
async function findClubWidePost(
  service: SupabaseClient,
  club: TestClub,
): Promise<string> {
  const found = (await readClubRows(service, "news_posts", club)).find(
    ({ audience }) => audience === "club",
  );
  if (found === undefined) {
    throw new Error(`${club.name} no tiene una noticia para todo el club`);
  }
  return String(found.id);
}

/** El identificador de la fila de `table` que cuelga de esa noticia. */
async function findIdOnPost(
  service: SupabaseClient,
  table: string,
  post: { readonly club: TestClub; readonly id: string },
): Promise<string> {
  const found = (await readClubRows(service, table, post.club)).find(
    ({ post_id }) => post_id === post.id,
  );
  if (found === undefined) {
    throw new Error(`${table} no tiene filas de la noticia ${post.id}`);
  }
  return String(found.id);
}

/** Apunta las portadas, las imágenes y los archivos sembrados del club, y
 * devuelve cómo borrar los que suba un test. Las noticias nuevas las borra
 * cada test por la API, y sus adjuntos se van con ellas. */
async function rememberUploads(
  service: SupabaseClient,
  club: TestClub,
): Promise<() => Promise<void>> {
  const uploadTables = ["news_inline_images", "news_cover_uploads"] as const;
  const seeded = await Promise.all(
    uploadTables.map(async (table) => ({
      table,
      ids: (await readClubRows(service, table, club)).map(({ id }) => id),
    })),
  );
  const seededFiles = new Set(await listClubFiles(service, club.id));

  return async () => {
    for (const { table, ids } of seeded) {
      await expectSupabaseSuccess(`borrar lo nuevo de ${table}`, () =>
        service
          .from(table)
          .delete()
          .eq("club_id", club.id)
          .not("id", "in", `(${ids.join(",")})`),
      );
    }
    const prefix = `${NEWS_BUCKET}/`;
    const uploaded = (await listClubFiles(service, club.id))
      .filter((file) => !seededFiles.has(file) && file.startsWith(prefix))
      .map((file) => file.slice(prefix.length));
    if (uploaded.length > 0) {
      await expectSupabaseSuccess("borrar los archivos nuevos", () =>
        service.storage.from(NEWS_BUCKET).remove(uploaded),
      );
    }
  };
}

describeWithTwoClubs("news", ({ clubs, appUrl }) => {
  const service = createServiceRoleClient(process.env);
  const run = { service, clubs, appUrl, tables: NEWS_TABLES };
  const { a, b } = clubs;
  const expectNewsUntouched = createWriteWatcher(NEWS_TABLES);
  const askAs = (key: AttackerKey, request: ApiRequest): Promise<ApiAnswer> =>
    ask(clientOf(appUrl, a, key), request);
  let ownPostId: string;
  let ownAttachmentId: string;
  let ownImageId: string;
  let foreignPostId: string;
  let foreignAttachmentId: string;
  let foreignImageId: string;
  let foreignCoverId: string;
  let foreignGroupId: string;
  let foreignUploadId: string;
  const askAsForeignAdmin = (request: ApiRequest): Promise<ApiAnswer> =>
    ask(clientOf(appUrl, b, "admin"), request);

  beforeAll(async () => {
    ownPostId = await findSeededId(service, "news_posts", a);
    const ownPost = { club: a, id: ownPostId };
    ownAttachmentId = await findIdOnPost(
      service,
      "news_post_attachments",
      ownPost,
    );
    ownImageId = await findIdOnPost(service, "news_inline_images", ownPost);
    foreignPostId = await findClubWidePost(service, b);
    const foreignPost = { club: b, id: foreignPostId };
    foreignAttachmentId = await findIdOnPost(
      service,
      "news_post_attachments",
      foreignPost,
    );
    foreignImageId = await findIdOnPost(
      service,
      "news_inline_images",
      foreignPost,
    );
    foreignCoverId = await findSeededId(service, "news_cover_uploads", b);
    // Un adjunto en preparación no tiene fila: es sólo un archivo en la
    // carpeta de quien lo sube, así que el de B lo sube su Admin.
    const uploaded = await askAsForeignAdmin({
      method: "POST",
      path: `${UPLOADS}?name=documento.pdf`,
      body: new Uint8Array(PDF),
    });
    foreignUploadId = dataOf<{ id: string }>(uploaded).id;
    foreignGroupId = await findSeededId(service, "groups", b);
  });

  // Que B todavía pueda borrarla dice que ningún ataque se la llevó.
  afterAll(async () => {
    const discarded = await askAsForeignAdmin({
      method: "DELETE",
      path: `${UPLOADS}/${foreignUploadId}`,
    });
    expect(discarded.status, discarded.body).toBe(204);
  });

  describe("listados", () => {
    const ownPostListing = {
      hiddenFrom: OUTSIDE_AUDIENCE,
      witness: "coach",
    } as const;

    itListsNothingForeign(run, [
      { name: "news", pathOf: () => NEWS },
      {
        name: "news/[id]",
        pathOf: () => `${NEWS}/${ownPostId}`,
        ...ownPostListing,
      },
      {
        name: "news/[id]/attachments/[attachmentId]",
        pathOf: () => `${NEWS}/${ownPostId}/attachments/${ownAttachmentId}`,
        ...ownPostListing,
      },
      {
        name: "news/publish/[id]",
        pathOf: () => `${PUBLISH}/${ownPostId}`,
        reachableBy: ADMIN_ONLY,
      },
    ]);

    // No es un listado como los demás: contesta con una redirección a la
    // dirección firmada, así que lo que se mira es adónde manda.
    it.each(ATTACKERS)(
      "GET news/images/[imageId] sólo manda al $attacker de A a un archivo de A",
      async ({ key }) => {
        const path = `${IMAGES}/${ownImageId}`;

        const response = await expectNewsUntouched(service, [b], () =>
          clientOf(appUrl, a, key)(path, { method: "GET" }),
        );

        const location = response.headers.get("location");
        if (!READERS.includes(key)) {
          expect(response.status).toBe(
            OUTSIDE_AUDIENCE.includes(key) ? 404 : 401,
          );
          expect(location).toBeNull();
          return;
        }
        expect(response.status).toBe(302);
        expect(location).toContain(
          `/${NEWS_BUCKET}/${a.id}/inline-images/${ownImageId}.webp`,
        );
        expect(location).not.toContain(b.id);
      },
    );

    it("GET news trae a la Player de A su noticia y ninguna más", async () => {
      const answer = await askAs("player", { method: "GET", path: NEWS });

      const { pinned, posts } = dataOf<{
        pinned: unknown;
        posts: readonly { readonly id: string }[];
      }>(answer);
      expect(pinned).toBeNull();
      expect(posts.map(({ id }) => id)).toEqual([ownPostId]);
    });
  });

  /** Cada ruta que recibe una noticia en la dirección, con una de B. */
  function postAttacks(nextStatus: "published" | "withdrawn"): readonly (Pick<
    ForeignIdAttack,
    "name" | "requestFor" | "reachableBy"
  > & {
    readonly forWithdrawn?: boolean;
  })[] {
    return [
      {
        name: "GET news/[id]",
        requestFor: (id) => ({ method: "GET", path: `${NEWS}/${id}` }),
        forWithdrawn: true,
      },
      {
        name: "GET news/[id]/attachments/[attachmentId]",
        requestFor: (id) => ({
          method: "GET",
          path: `${NEWS}/${id}/attachments/${foreignAttachmentId}`,
        }),
      },
      {
        name: "POST news/[id]/pin",
        requestFor: (id) => ({
          method: "POST",
          path: `${NEWS}/${id}/pin`,
          body: { until: null },
        }),
        reachableBy: ADMIN_ONLY,
        forWithdrawn: true,
      },
      {
        name: "DELETE news/[id]/pin",
        requestFor: (id) => ({ method: "DELETE", path: `${NEWS}/${id}/pin` }),
        reachableBy: ADMIN_ONLY,
      },
      {
        name: "GET news/publish/[id]",
        requestFor: (id) => ({ method: "GET", path: `${PUBLISH}/${id}` }),
        reachableBy: PUBLISHERS,
      },
      {
        name: "PATCH news/publish/[id]",
        requestFor: (id) => ({
          method: "PATCH",
          path: `${PUBLISH}/${id}`,
          body: EDIT,
        }),
        reachableBy: PUBLISHERS,
        forWithdrawn: true,
      },
      {
        name: "DELETE news/publish/[id]",
        requestFor: (id) => ({ method: "DELETE", path: `${PUBLISH}/${id}` }),
        reachableBy: PUBLISHERS,
        forWithdrawn: true,
      },
      {
        name: `PUT news/publish/[id]/status a ${nextStatus}`,
        requestFor: (id) => ({
          method: "PUT",
          path: `${PUBLISH}/${id}/status`,
          body: { status: nextStatus },
        }),
        reachableBy: PUBLISHERS,
        forWithdrawn: true,
      },
      {
        name: "POST news/publish/[id]/attachments",
        requestFor: (id) => ({
          method: "POST",
          path: `${PUBLISH}/${id}/attachments?name=documento.pdf`,
          body: new Uint8Array(PDF),
        }),
        reachableBy: PUBLISHERS,
      },
      {
        name: "DELETE news/publish/[id]/attachments/[attachmentId]",
        requestFor: (id) => ({
          method: "DELETE",
          path: `${PUBLISH}/${id}/attachments/${foreignAttachmentId}`,
        }),
        reachableBy: PUBLISHERS,
      },
    ];
  }

  describe("identificador de otro club", () => {
    itAnswersAsUnknown(run, [
      ...postAttacks("withdrawn").map((attack) => ({
        ...attack,
        foreignId: () => foreignPostId,
        refusal: POST_NOT_FOUND,
      })),
      {
        name: "GET news/images/[imageId]",
        foreignId: () => foreignImageId,
        requestFor: (id) => ({ method: "GET", path: `${IMAGES}/${id}` }),
        refusal: { status: 404, proof: "No existe esa imagen." },
      },
      {
        name: "DELETE news/publish/uploads/[uploadId]",
        foreignId: () => foreignUploadId,
        requestFor: (id) => ({ method: "DELETE", path: `${UPLOADS}/${id}` }),
        reachableBy: PUBLISHERS,
        refusal: { status: 404, proof: "No existe ese adjunto." },
      },
    ]);

    it.each(ACTIVE_ATTACKERS.filter(({ key }) => READERS.includes(key)))(
      "GET news/[id]/attachments/[attachmentId] de una noticia de A no baja un adjunto de B al $attacker de A",
      async ({ key, attacker }) => {
        const answer = await expectNewsUntouched(service, [a, b], () =>
          expectSameAnswerAsUnknown(clientOf(appUrl, a, key), {
            attacker,
            foreign: foreignAttachmentId,
            requestFor: (id) => ({
              method: "GET",
              path: `${NEWS}/${ownPostId}/attachments/${id}`,
            }),
          }),
        );

        expect(answer.status, answer.body).toBe(404);
        expect(answer.body).toContain("No existe ese adjunto.");
      },
    );
  });

  describe("identificador de otro club · noticia retirada", () => {
    const setForeignStatus = (status: "published" | "withdrawn") =>
      expectSupabaseSuccess(`dejar la noticia de B como ${status}`, () =>
        service.from("news_posts").update({ status }).eq("id", foreignPostId),
      );

    beforeAll(() => setForeignStatus("withdrawn"));
    afterAll(() => setForeignStatus("published"));

    itAnswersAsUnknown(
      run,
      postAttacks("published")
        .filter(({ forWithdrawn }) => forWithdrawn === true)
        .map((attack) => ({
          ...attack,
          foreignId: () => foreignPostId,
          refusal: POST_NOT_FOUND,
        })),
    );
  });

  describe("identificador de otro club en el cuerpo", () => {
    const groupRefusal = {
      status: 400,
      proof: "Uno de los grupos de la audiencia no existe en tu club.",
    };
    const coverRefusal = { status: 400, proof: "cover_upload_missing" };
    const toGroup = (groupId: string) => ({
      audience: { kind: "groups", groupIds: [groupId] },
    });

    itAnswersAsUnknown(run, [
      {
        name: "POST news/publish con un grupo en la audiencia",
        foreignId: () => foreignGroupId,
        requestFor: (id) => ({
          method: "POST",
          path: PUBLISH,
          body: { ...DRAFT, ...toGroup(id) },
        }),
        reachableBy: PUBLISHERS,
        refusal: groupRefusal,
      },
      {
        name: "POST news/publish con un adjunto",
        foreignId: () => foreignUploadId,
        requestFor: (id) => ({
          method: "POST",
          path: PUBLISH,
          body: { ...DRAFT, attachmentUploadIds: [id] },
        }),
        reachableBy: PUBLISHERS,
        refusal: { status: 400, proof: "attachment_upload_missing" },
      },
      {
        name: "POST news/publish con una portada",
        foreignId: () => foreignCoverId,
        requestFor: (id) => ({
          method: "POST",
          path: PUBLISH,
          body: { ...DRAFT, coverUploadId: id },
        }),
        reachableBy: PUBLISHERS,
        refusal: coverRefusal,
      },
      {
        name: "PATCH news/publish/[id] de A con un grupo en la audiencia",
        foreignId: () => foreignGroupId,
        requestFor: (id) => ({
          method: "PATCH",
          path: `${PUBLISH}/${ownPostId}`,
          body: { ...EDIT, ...toGroup(id) },
        }),
        reachableBy: ADMIN_ONLY,
        refusal: groupRefusal,
      },
      {
        name: "PATCH news/publish/[id] de A con una portada",
        foreignId: () => foreignCoverId,
        requestFor: (id) => ({
          method: "PATCH",
          path: `${PUBLISH}/${ownPostId}`,
          body: { ...EDIT, coverUploadId: id },
        }),
        reachableBy: ADMIN_ONLY,
        refusal: coverRefusal,
      },
    ]);
  });

  describe("lo que A publica en lo suyo", () => {
    let sweepOwnRows: () => Promise<void>;
    let sweepOwnUploads: () => Promise<void>;
    let publishedIds: string[] = [];

    beforeAll(async () => {
      sweepOwnRows = await rememberSeededRows(service, a);
      sweepOwnUploads = await rememberUploads(service, a);
    });

    afterEach(async () => {
      for (const id of publishedIds) {
        const withdrawn = await askAs("admin", {
          method: "PUT",
          path: `${PUBLISH}/${id}/status`,
          body: { status: "withdrawn" },
        });
        expect(withdrawn.status, withdrawn.body).toBe(200);
        const deleted = await askAs("admin", {
          method: "DELETE",
          path: `${PUBLISH}/${id}`,
        });
        expect(deleted.status, deleted.body).toBe(204);
      }
      publishedIds = [];
      await sweepOwnUploads();
      await sweepOwnRows();
    });

    /** Corre algo que el Admin de A puede hacer, afirma que salió bien y que
     * ni las filas ni los archivos de B se movieron. */
    async function expectOnlyOwnClubChanged(
      request: ApiRequest,
    ): Promise<ApiAnswer> {
      const foreignFiles = await listClubFiles(service, b.id);

      const answer = await expectNewsUntouched(service, [b], () =>
        askAs("admin", request),
      );

      expect(answer.status, answer.body).toBeLessThan(300);
      expectNoTraceOf(
        b,
        answer,
        `${request.method} ${request.path} como Admin`,
      );
      expect(await listClubFiles(service, b.id)).toEqual(foreignFiles);
      return answer;
    }

    async function publish(
      draft: Readonly<Record<string, unknown>>,
    ): Promise<string> {
      const answer = await expectOnlyOwnClubChanged({
        method: "POST",
        path: PUBLISH,
        body: draft,
      });
      const { id } = dataOf<{ id: string }>(answer);
      publishedIds.push(id);
      return id;
    }

    it("POST news/publish a todo el club avisa a los socios de A y a ninguno de B", async () => {
      const postId = await publish(DRAFT);

      const notified = (await readClubRows(service, "notifications", a))
        .filter(({ data }) => (data as Row).postId === postId)
        .map(({ user_id }) => user_id);
      expect(notified.length).toBeGreaterThan(0);
      const ownMembers = Object.values(a.members).map(({ userId }) => userId);
      expect(ownMembers).toEqual(expect.arrayContaining(notified));
    });

    it("POST news/publish con una imagen de B en el cuerpo no se la lleva", async () => {
      const postId = await publish({
        ...DRAFT,
        body: `Cuerpo con ![imagen](${IMAGES}/${foreignImageId})`,
      });

      const [image] = (
        await readClubRows(service, "news_inline_images", b)
      ).filter(({ id }) => id === foreignImageId);
      expect(image?.post_id).toBe(foreignPostId);
      expect(postId).not.toBe(foreignPostId);
      const fetched = await askAs("admin", {
        method: "GET",
        path: `${IMAGES}/${foreignImageId}`,
      });
      expect(fetched.status, fetched.body).toBe(404);
    });

    it("POST news/[id]/pin y DELETE fijan y sueltan sólo la noticia de A", async () => {
      const postId = await publish(DRAFT);

      await expectOnlyOwnClubChanged({
        method: "POST",
        path: `${NEWS}/${postId}/pin`,
        body: { until: null },
      });
      await expectOnlyOwnClubChanged({
        method: "DELETE",
        path: `${NEWS}/${postId}/pin`,
      });
    });

    it("POST news/publish/uploads y DELETE suben y borran sólo en la carpeta de A", async () => {
      const uploaded = await expectOnlyOwnClubChanged({
        method: "POST",
        path: `${UPLOADS}?name=documento.pdf`,
        body: new Uint8Array(PDF),
      });
      const { id } = dataOf<{ id: string }>(uploaded);

      const ownFiles = await listClubFiles(service, a.id);
      expect(ownFiles.filter((file) => file.endsWith(`/${id}`))).toHaveLength(
        1,
      );

      await expectOnlyOwnClubChanged({
        method: "DELETE",
        path: `${UPLOADS}/${id}`,
      });
    });

    it.each(["cover", "inline_image"])(
      "POST news/publish/uploads de tipo %s deja la fila y los archivos en A",
      async (kind) => {
        const uploaded = await expectOnlyOwnClubChanged({
          method: "POST",
          path: `${UPLOADS}?name=imagen.png&kind=${kind}`,
          body: await createImage(),
        });
        const { id } = dataOf<{ id: string }>(uploaded);

        const table =
          kind === "cover" ? "news_cover_uploads" : "news_inline_images";
        const ownIds = (await readClubRows(service, table, a)).map(
          (row) => row.id,
        );
        expect(ownIds).toContain(id);
      },
    );

    it("POST news/publish/[id]/attachments y DELETE adjuntan y quitan sólo en la noticia propia", async () => {
      const postId = await publish(DRAFT);

      const attached = await expectOnlyOwnClubChanged({
        method: "POST",
        path: `${PUBLISH}/${postId}/attachments?name=documento.pdf`,
        body: new Uint8Array(PDF),
      });
      const { id } = dataOf<{ id: string }>(attached);

      await expectOnlyOwnClubChanged({
        method: "DELETE",
        path: `${PUBLISH}/${postId}/attachments/${id}`,
      });
    });
  });
});
