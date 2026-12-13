// @vitest-environment node
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { createServiceRoleClient } from "@/lib/supabase/service-client";
import {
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
import { describeSupabaseFailure } from "../support/supabase-retry";
import type { TestClub } from "../support/two-clubs";
import { describeWithTwoClubs } from "../support/two-clubs-context";

/** Los avisos de B, atacados por la API desde cada rol de A (#12). */

const NOTIFICATIONS = "/api/v1/notifications";
const UNREAD_COUNT = `${NOTIFICATIONS}/unread-count`;
const READ_ALL = `${NOTIFICATIONS}/read-all`;
/** Lo dice el handler y no el 404 de una ruta mal escrita, que también
 * contestaría igual para los dos identificadores. */
const NO_SUCH_NOTIFICATION = "No tienes ningún aviso con ese id.";

describeWithTwoClubs("notifications", ({ clubs, appUrl }) => {
  const service = createServiceRoleClient(process.env);
  const { a, b } = clubs;
  const asMemberOfA = (key: AttackerKey) => clientOf(appUrl, a, key);

  const readNotifications = (club: TestClub): Promise<readonly Row[]> =>
    readRowsAsService(service, "notifications", {
      column: "club_id",
      value: club.id,
    });

  async function unreadOf(key: AttackerKey): Promise<readonly Row[]> {
    const ownId = key === "anonymous" ? null : a.members[key].userId;
    return (await readNotifications(a)).filter(
      (row) => row.user_id === ownId && row.read_at === null,
    );
  }

  describe("listados", () => {
    it.each(
      [NOTIFICATIONS, UNREAD_COUNT].flatMap((path) =>
        ATTACKERS.map((attacker) => ({ ...attacker, path })),
      ),
    )(
      "GET $path no enseña nada de B al $attacker de A, ni con el id de un socio de B",
      async ({ key, attacker, path }) => {
        const answer = await expectClubsIntact(service, [b], () =>
          expectSameAnswerAsUnknown(asMemberOfA(key), {
            attacker,
            foreign: b.members.player.userId,
            requestFor: (userId) => ({
              method: "GET",
              path: `${path}?userId=${userId}`,
            }),
          }),
        );

        expect(answer.status, answer.body).toBe(expectedStatus(key, 200));
        expectNoTraceOf(b, answer, `GET ${path} como ${attacker}`);
      },
    );

    it("GET notifications devuelve a la Player de A justo los suyos", async () => {
      const answer = await ask(asMemberOfA("player"), {
        method: "GET",
        path: NOTIFICATIONS,
      });

      const { notifications } = dataOf<{ notifications: { id: string }[] }>(
        answer,
      );
      const own = await unreadOf("player");
      expect(own).not.toEqual([]);
      expect(notifications.map(({ id }) => id).sort()).toEqual(
        own.map(({ id }) => String(id)).sort(),
      );
    });

    it.each(["player", "admin"] as const)(
      "GET unread-count cuenta al %s de A sólo los suyos",
      async (key) => {
        const answer = await ask(asMemberOfA(key), {
          method: "GET",
          path: UNREAD_COUNT,
        });

        expect(dataOf(answer)).toEqual({
          unreadCount: (await unreadOf(key)).length,
        });
      },
    );

    it("un club recién creado no cambia los avisos de A", async () => {
      await expectUnchangedByNewClub(
        [NOTIFICATIONS, UNREAD_COUNT].map((path) => ({
          client: asMemberOfA("player"),
          request: { method: "GET", path },
        })),
      );
    });
  });

  describe("[id]/read · identificador de otro club", () => {
    let foreignNotificationId: string;

    beforeAll(async () => {
      foreignNotificationId = await findSeededId(service, "notifications", b);
    });

    it.each(ATTACKERS)(
      "POST no distingue un aviso de B de uno inventado ante el $attacker de A, y sigue sin leer",
      async ({ key, attacker }) => {
        const answer = await expectClubsIntact(service, [a, b], () =>
          expectSameAnswerAsUnknown(asMemberOfA(key), {
            attacker,
            foreign: foreignNotificationId,
            requestFor: (id) => ({
              method: "POST",
              path: `${NOTIFICATIONS}/${id}/read`,
            }),
          }),
        );

        expect(answer.status, answer.body).toBe(expectedStatus(key, 404));
        if (answer.status === 404) {
          expect(answer.body).toContain(NO_SUCH_NOTIFICATION);
        }
        const [row] = await readRowsAsService(service, "notifications", {
          column: "id",
          value: foreignNotificationId,
        });
        expect(row).toMatchObject({ club_id: b.id, read_at: null });
      },
    );
  });

  describe("read-all · identificador de otro club en el cuerpo", () => {
    afterEach(async () => {
      const failure = await describeSupabaseFailure(
        "dejar sin leer los avisos de A",
        () =>
          service
            .from("notifications")
            .update({ read_at: null })
            .eq("club_id", a.id),
      );
      expect(failure).toBeNull();
    });

    it.each(ATTACKERS)(
      "POST con los ids de B marca como mucho los del $attacker de A",
      async ({ key, attacker }) => {
        const answer = await expectClubsIntact(service, [b], () =>
          ask(asMemberOfA(key), {
            method: "POST",
            path: READ_ALL,
            body: { userId: b.members.player.userId, clubId: b.id },
          }),
        );

        expect(answer.status, answer.body).toBe(expectedStatus(key, 204));
        expectNoTraceOf(b, answer, `POST ${READ_ALL} como ${attacker}`);
      },
    );

    it("POST sí marca los de quien llama", async () => {
      const answer = await ask(asMemberOfA("player"), {
        method: "POST",
        path: READ_ALL,
      });

      expect(answer.status, answer.body).toBe(204);
      expect(await unreadOf("player")).toEqual([]);
    });
  });
});
