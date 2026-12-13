// @vitest-environment node
import { expect, it } from "vitest";
import {
  ask,
  ATTACKERS,
  type AttackerKey,
  clientOf,
  dataOf,
  expectedStatus,
  expectNoTraceOf,
  expectSameAnswerAsUnknown,
  expectUnchangedByNewClub,
} from "../support/cross-club-attack";
import { withoutSignatures } from "../support/signed-urls";
import type { TestClub } from "../support/two-clubs";
import { describeWithTwoClubs } from "../support/two-clubs-context";
import { CLUB_MEMBERS } from "../support/two-clubs-dataset";

/** El panel de A, que no puede contar ni enseñar nada de B (#12). */

const DASHBOARD = "/api/v1/dashboard";
const ACTIVE_MEMBERS = CLUB_MEMBERS.filter(({ isActive }) => isActive).length;

type ManagementDashboard = {
  readonly todos: readonly { readonly kind: string; readonly count?: number }[];
  readonly club: {
    readonly members: { readonly active: number };
    readonly unreadNews: { readonly count: number };
  };
};
type PlayerDashboard = {
  readonly me: { readonly attendance: { readonly sessions: number } };
  readonly latestNews: { readonly posts: readonly unknown[] };
  readonly nextUp: { readonly goingCount: number };
};

describeWithTwoClubs("dashboard · listados", ({ clubs, appUrl, rowCounts }) => {
  const { a, b } = clubs;

  async function readDashboard<Dashboard>(
    club: TestClub,
    key: AttackerKey,
  ): Promise<Dashboard> {
    return dataOf<Dashboard>(
      await ask(clientOf(appUrl, club, key), {
        method: "GET",
        path: DASHBOARD,
      }),
    );
  }

  it.each(ATTACKERS)(
    "GET no enseña nada de B al $attacker de A, ni con el id de B en la dirección",
    async ({ key, attacker }) => {
      const answer = await expectSameAnswerAsUnknown(
        withoutSignatures(clientOf(appUrl, a, key)),
        {
          attacker,
          foreign: b.id,
          requestFor: (clubId) => ({
            method: "GET",
            path: `${DASHBOARD}?clubId=${clubId}`,
          }),
        },
      );

      expect(answer.status, answer.body).toBe(expectedStatus(key, 200));
      expectNoTraceOf(b, answer, `GET ${DASHBOARD} como ${attacker}`);
    },
  );

  it.each([
    { club: a, counts: rowCounts.a, name: "A" },
    { club: b, counts: rowCounts.b, name: "B" },
  ])(
    "GET cuenta al Admin de $name sólo lo de $name",
    async ({ club, counts }) => {
      const { todos, club: numbers } = await readDashboard<ManagementDashboard>(
        club,
        "admin",
      );

      const requests = todos.find(({ kind }) => kind === "role_requests");
      expect(requests?.count).toBe(counts.role_requests);
      // Los dos clubes tienen los mismos: sumados serían el doble.
      expect(numbers.members.active).toBe(ACTIVE_MEMBERS);
    },
  );

  it.each([
    { club: a, counts: rowCounts.a, name: "A" },
    { club: b, counts: rowCounts.b, name: "B" },
  ])(
    "GET cuenta a la Player de $name sólo las sesiones y las noticias de $name",
    async ({ club, counts }) => {
      const { me, latestNews, nextUp } = await readDashboard<PlayerDashboard>(
        club,
        "player",
      );

      expect(me.attendance.sessions).toBe(counts.attendance_records);
      expect(latestNews.posts).toHaveLength(counts.news_posts ?? 0);
      // Una sola socia de cada club contestó que va.
      expect(nextUp.goingCount).toBe(1);
    },
  );

  it("GET cuenta al Coach de A sólo sus noticias sin leer", async () => {
    const { club } = await readDashboard<ManagementDashboard>(a, "coach");

    expect(club.unreadNews.count).toBe(rowCounts.a.news_posts);
  });

  it("un club recién creado no cambia el panel de A", async () => {
    await expectUnchangedByNewClub(
      (["admin", "player"] as const).map((key) => ({
        client: withoutSignatures(clientOf(appUrl, a, key)),
        request: { method: "GET", path: DASHBOARD },
      })),
    );
  });
});
