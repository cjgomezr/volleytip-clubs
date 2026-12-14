// @vitest-environment node
import { randomUUID } from "node:crypto";
import {
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  type TestContext,
} from "vitest";
import { createServiceRoleClient } from "@/lib/supabase/service-client";
import {
  type ApiAnswer,
  type ApiRequest,
  ask,
  ATTACKERS,
  type AttackerKey,
  clientOf,
  dataOf,
  expectClubsIntact,
  expectedStatus,
  expectNoTraceOf,
  expectSameAnswerAsUnknown,
  expectUnchangedByNewClub,
  findSeededId,
} from "../support/cross-club-attack";
import { readRowsAsService, type Row } from "../support/direct-session";
import { withoutSignatures } from "../support/signed-urls";
import { describeSupabaseFailure } from "../support/supabase-retry";
import type { TestClub } from "../support/two-clubs";
import { describeWithTwoClubs } from "../support/two-clubs-context";
import { CLUB_MEMBERS } from "../support/two-clubs-dataset";
import { createTwoClubsDependencies } from "../support/two-clubs-dependencies";
import {
  expectIsolated,
  FOREIGN_EMAIL_QUOTA,
  FOREIGN_EMAIL_REQUEST_ID,
} from "./known-leaks";

/** El directorio de B, atacado por la API desde cada rol de A (#12). */

const DIRECTORY = "/api/v1/directory";
const EXPORT = `${DIRECTORY}/export`;
const EMAILS = `${DIRECTORY}/emails`;
const EMAIL_SENDS_TABLE = "directory_email_sends";

const EVERYONE: readonly AttackerKey[] = [
  "admin",
  "coach",
  "committee",
  "player",
];
const GROUP_MANAGERS: readonly AttackerKey[] = ["admin", "coach", "committee"];
/** Quien ve el contacto de todos: sólo ellos exportan y escriben correos. */
const OFFICE: readonly AttackerKey[] = ["admin", "committee"];
const ADMIN_ONLY: readonly AttackerKey[] = ["admin"];

const ACTIVE_MEMBERS = CLUB_MEMBERS.filter(({ isActive }) => isActive).length;
/** La única fila del CSV cuando ningún socio pasa el filtro. */
const HEADER_ROWS = 1;
const RECENT_SEND_EMAILS = 3;

type Listing = {
  readonly members: readonly { readonly userId: string }[];
  readonly total: number;
};
type EmailQuota = { readonly remaining: number };

function csvRowCount({ body }: ApiAnswer): number {
  return body.split("\r\n").filter((line) => line !== "").length;
}

describeWithTwoClubs("directory", ({ clubs, appUrl, unseededTables }) => {
  const service = createServiceRoleClient(process.env);
  const { a, b } = clubs;
  const asMemberOfA = (key: AttackerKey) =>
    withoutSignatures(clientOf(appUrl, a, key));
  const foreignUserId = b.members.player.userId;
  const foreignIds = { group: "", position: "" };

  const readEmailSends = (club: TestClub): Promise<readonly Row[]> =>
    readRowsAsService(service, EMAIL_SENDS_TABLE, {
      column: "club_id",
      value: club.id,
    });

  beforeAll(async () => {
    foreignIds.group = await findSeededId(service, "groups", b);
    foreignIds.position = await findSeededId(service, "club_positions", b);
  });

  /** Exportar y escribir correos dejan cada uno su línea en la bitácora. */
  afterEach(async () => {
    const failure = await describeSupabaseFailure(
      "borrar de la bitácora de A lo que hizo el test",
      () =>
        service
          .from("audit_log")
          .delete()
          .eq("club_id", a.id)
          .in("action", ["directory.exported", "directory.email_sent"]),
    );
    expect(failure).toBeNull();
  });

  describe("listados", () => {
    it.each(
      [
        { path: DIRECTORY, reachableBy: EVERYONE },
        {
          path: `${DIRECTORY}?sort=attendance&direction=desc`,
          reachableBy: EVERYONE,
        },
        {
          path: `${DIRECTORY}?includeInactive=true`,
          reachableBy: ADMIN_ONLY,
        },
        { path: EXPORT, reachableBy: OFFICE },
        { path: `${EXPORT}?includeInactive=true`, reachableBy: ADMIN_ONLY },
        { path: EMAILS, reachableBy: OFFICE },
      ].flatMap((listing) =>
        ATTACKERS.map((attacker) => ({ ...listing, ...attacker })),
      ),
    )(
      "GET $path no enseña nada de B al $attacker de A",
      async ({ key, attacker, path, reachableBy }) => {
        const answer = await expectClubsIntact(service, [b], () =>
          ask(asMemberOfA(key), { method: "GET", path }),
        );

        expect(answer.status, answer.body).toBe(
          expectedStatus(key, 200, reachableBy),
        );
        expectNoTraceOf(b, answer, `GET ${path} como ${attacker}`);
      },
    );

    it("GET directory devuelve al Admin de A justo los socios de A", async () => {
      const answer = await ask(asMemberOfA("admin"), {
        method: "GET",
        path: `${DIRECTORY}?includeInactive=true`,
      });

      const { members, total } = dataOf<Listing>(answer);
      expect(members.map(({ userId }) => userId).sort()).toEqual(
        Object.values(a.members)
          .map(({ userId }) => userId)
          .sort(),
      );
      expect(total).toBe(CLUB_MEMBERS.length);
    });

    it("GET directory buscando el marcador de B no encuentra a nadie", async () => {
      const answer = await ask(asMemberOfA("admin"), {
        method: "GET",
        path: `${DIRECTORY}?q=${b.marker}&includeInactive=true`,
      });

      expect(dataOf<Listing>(answer).members).toEqual([]);
      expectNoTraceOf(b, answer, `GET ${DIRECTORY}?q= como Admin`);
    });

    it("GET export da al Admin de A los correos de A y una fila por socio activo", async () => {
      const answer = await ask(asMemberOfA("admin"), {
        method: "GET",
        path: EXPORT,
      });

      expect(answer.body).toContain(a.members.player.email);
      expect(csvRowCount(answer)).toBe(HEADER_ROWS + ACTIVE_MEMBERS);
    });

    it("un club recién creado no cambia los listados de A", async () => {
      await expectUnchangedByNewClub(
        [DIRECTORY, EXPORT, EMAILS].map((path) => ({
          client: asMemberOfA("admin"),
          request: { method: "GET", path },
        })),
      );
    });
  });

  describe("identificador de otro club en un filtro", () => {
    const filters = [
      {
        name: "directory?position=",
        path: `${DIRECTORY}?position=`,
        foreignId: () => foreignIds.position,
        reachableBy: EVERYONE,
      },
      {
        name: "directory?group=",
        path: `${DIRECTORY}?group=`,
        foreignId: () => foreignIds.group,
        reachableBy: GROUP_MANAGERS,
      },
      {
        name: "directory/export?position=",
        path: `${EXPORT}?position=`,
        foreignId: () => foreignIds.position,
        reachableBy: OFFICE,
      },
      {
        name: "directory/export?group=",
        path: `${EXPORT}?group=`,
        foreignId: () => foreignIds.group,
        reachableBy: OFFICE,
      },
      {
        name: "directory/export?member=",
        path: `${EXPORT}?member=`,
        foreignId: () => foreignUserId,
        reachableBy: OFFICE,
      },
    ];

    it.each(
      filters.flatMap((filter) =>
        ATTACKERS.map((attacker) => ({ ...filter, ...attacker })),
      ),
    )(
      "GET $name no distingue lo de B de algo inventado ante el $attacker de A",
      async ({ key, attacker, name, path, foreignId, reachableBy }) => {
        const answer = await expectClubsIntact(service, [b], () =>
          expectSameAnswerAsUnknown(asMemberOfA(key), {
            attacker,
            foreign: foreignId(),
            requestFor: (id) => ({ method: "GET", path: `${path}${id}` }),
          }),
        );

        expect(answer.status, answer.body).toBe(
          expectedStatus(key, 200, reachableBy),
        );
        expectNoTraceOf(b, answer, `GET ${name} como ${attacker}`);
        if (answer.status !== 200) {
          return;
        }
        if (path.startsWith(EXPORT)) {
          expect(csvRowCount(answer), answer.body).toBe(HEADER_ROWS);
        } else {
          expect(dataOf<Listing>(answer).members).toEqual([]);
        }
      },
    );
  });

  describe("[id]/photo · identificador de otro club", () => {
    it.each(
      (["player", "inactive"] as const).flatMap((target) =>
        ATTACKERS.map((attacker) => ({ ...attacker, target })),
      ),
    )(
      "GET no da ni la foto ni su dirección del socio $target de B al $attacker de A",
      async ({ key, attacker, target }) => {
        const answer = await expectClubsIntact(service, [a, b], () =>
          expectSameAnswerAsUnknown(asMemberOfA(key), {
            attacker,
            foreign: b.members[target].userId,
            requestFor: (id) => ({
              method: "GET",
              path: `${DIRECTORY}/${id}/photo`,
            }),
          }),
        );

        expect(answer.status, answer.body).toBe(expectedStatus(key, 404));
        expect(answer.body).not.toMatch(/photoUrl|https?:|token=/);
        if (answer.status === 404) {
          // Lo dice el handler, no el 404 de una ruta mal escrita.
          expect(answer.body).toContain("directorio del club");
        }
      },
    );

    // La siembra no sube la versión grande, así que su dirección llega vacía.
    // Lo que importa es que aquí contesta 200, y arriba 404.
    it("GET sí encuentra a la Player de A", async () => {
      const answer = await ask(asMemberOfA("player"), {
        method: "GET",
        path: `${DIRECTORY}/${a.members.player.userId}/photo`,
      });

      expect(dataOf(answer)).toHaveProperty("photoUrl");
    });
  });

  describe("emails · identificador de otro club en el cuerpo", () => {
    const emailTo = (
      recipientIds: readonly string[],
      requestId: string = randomUUID(),
    ): ApiRequest => ({
      method: "POST",
      path: EMAILS,
      body: {
        requestId,
        subject: "Asunto de prueba",
        message: "Mensaje de prueba",
        recipientIds,
      },
    });

    it.each(ATTACKERS)(
      "POST a un socio de B responde como a uno inventado ante el $attacker de A",
      async ({ key, attacker }) => {
        const sendsBefore = [await readEmailSends(a), await readEmailSends(b)];

        const answer = await expectClubsIntact(service, [a, b], () =>
          expectSameAnswerAsUnknown(asMemberOfA(key), {
            attacker,
            foreign: foreignUserId,
            requestFor: (userId) => emailTo([userId]),
          }),
        );

        expect(answer.status, answer.body).toBe(
          expectedStatus(key, 400, OFFICE),
        );
        expect([await readEmailSends(a), await readEmailSends(b)]).toEqual(
          sendsBefore,
        );
      },
    );

    const { directoryEmailSends } = createTwoClubsDependencies(
      process.env,
      clubs.runId,
    );
    const canRestoreSends =
      directoryEmailSends !== null &&
      !unseededTables.includes(EMAIL_SENDS_TABLE);

    // Donde no se puede borrar `directory_email_sends`, cada envío se quedaría
    // para siempre: estos casos sólo corren contra un Supabase local.
    describe.runIf(canRestoreSends)("con envíos de verdad", () => {
      let seededSends: readonly Row[];

      beforeAll(async () => {
        seededSends = [
          ...(await readEmailSends(a)),
          ...(await readEmailSends(b)),
        ];
      });

      afterEach(async () => {
        await directoryEmailSends?.remove([a.id, b.id]);
        const failure = await describeSupabaseFailure(
          "devolver los envíos sembrados",
          () => service.from(EMAIL_SENDS_TABLE).insert([...seededSends]),
        );
        expect(failure).toBeNull();
      });

      /** Sin proveedor el envío contesta 503 antes de reservar nada. En CI
       * la app siempre lo tiene, así que allí el 503 es un fallo. */
      function skipWithoutEmailProvider(
        context: TestContext,
        answer: ApiAnswer,
      ): void {
        if (answer.status === 503 && (process.env.CI ?? "") === "") {
          context.skip(
            'arranca la app con NODE_OPTIONS="--require ./tests/support/fake-email-provider.cjs"',
          );
        }
      }

      async function readRemaining(): Promise<number> {
        const answer = await ask(asMemberOfA("admin"), {
          method: "GET",
          path: EMAILS,
        });
        return dataOf<EmailQuota>(answer).remaining;
      }

      it("POST a un socio de A y a otro de B sólo escribe al de A", async (context) => {
        const answer = await expectClubsIntact(service, [b], () =>
          ask(
            asMemberOfA("admin"),
            emailTo([a.members.coach.userId, foreignUserId]),
          ),
        );

        skipWithoutEmailProvider(context, answer);
        expect(dataOf(answer)).toMatchObject({ sentCount: 1, failed: [] });
        expectNoTraceOf(b, answer, `POST ${EMAILS} como Admin`);
        const log = await readRowsAsService(service, "audit_log", {
          column: "action",
          value: "directory.email_sent",
        });
        expect(log.filter((row) => row.club_id === a.id)).toEqual([
          expect.objectContaining({
            metadata: expect.objectContaining({
              recipientCount: 1,
              sentCount: 1,
            }),
          }),
        ]);
      });

      it(FOREIGN_EMAIL_REQUEST_ID, async (context) => {
        const foreignSends = await readEmailSends(b);
        const [foreignSend] = foreignSends;
        if (foreignSend === undefined) {
          throw new Error(`${b.name} no tiene envíos: no hay qué atacar`);
        }
        const send = (requestId: string) =>
          ask(
            asMemberOfA("admin"),
            emailTo([a.members.coach.userId], requestId),
          );

        const unknownAnswer = await send(randomUUID());
        skipWithoutEmailProvider(context, unknownAnswer);
        expect(unknownAnswer.status, unknownAnswer.body).toBe(200);
        const foreignAnswer = await expectClubsIntact(service, [b], () =>
          send(String(foreignSend.request_id)),
        );
        expect(await readEmailSends(b)).toEqual(foreignSends);

        // No se comparan los cuerpos: cada envío que sale resta uno al cupo.
        await expectIsolated(FOREIGN_EMAIL_REQUEST_ID, async () => {
          expect(foreignAnswer.status, foreignAnswer.body).toBe(
            unknownAnswer.status,
          );
        });
      });

      it(FOREIGN_EMAIL_QUOTA, async () => {
        const before = await readRemaining();
        if (before < RECENT_SEND_EMAILS) {
          throw new Error(
            `quedan ${before} correos en el cupo: otro envío de hoy taparía la fuga`,
          );
        }

        const failure = await describeSupabaseFailure(
          "apuntar un envío de hoy de B",
          () =>
            service.from(EMAIL_SENDS_TABLE).insert({
              club_id: b.id,
              sender_id: b.members.admin.userId,
              request_id: randomUUID(),
              reserved_count: RECENT_SEND_EMAILS,
              sent_count: RECENT_SEND_EMAILS,
            }),
        );
        expect(failure).toBeNull();
        const after = await readRemaining();

        await expectIsolated(FOREIGN_EMAIL_QUOTA, async () => {
          expect(
            after,
            `GET ${EMAILS} como Admin: los correos de B restan del cupo de A`,
          ).toBe(before);
        });
      });
    });
  });
});
