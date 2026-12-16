// @vitest-environment node
import { afterAll, beforeAll, expect, it } from "vitest";
import { createServiceRoleClient } from "@/lib/supabase/service-client";
import { addClubDays, clubCalendarDate } from "@/lib/time/club-calendar";
import {
  ACTIVE_ATTACKERS,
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
} from "../support/cross-club-attack";
import { readRowsAsService, type Row } from "../support/direct-session";
import { runWithCleanup } from "../support/run-with-cleanup";
import { withoutSignatures } from "../support/signed-urls";
import { describeSupabaseFailure } from "../support/supabase-retry";
import type { TestClub } from "../support/two-clubs";
import { describeWithTwoClubs } from "../support/two-clubs-context";
import { CLUB_MEMBERS } from "../support/two-clubs-dataset";

/** El panel de A, que no puede contar ni enseñar nada de B (#12). */

const DASHBOARD = "/api/v1/dashboard";
const ACTIVE_MEMBERS = CLUB_MEMBERS.filter(({ isActive }) => isActive).length;

/** Antes del entrenamiento sembrado, que es de hace una semana. */
const SEASON_STARTED_DAYS_AGO = 30;

/** Cambios en B que moverían los números del panel de A si los contara. */
const CHANGES_IN_B: readonly {
  readonly table: string;
  readonly change: Row;
}[] = [
  { table: "attendance_records", change: { status: "absent" } },
  { table: "event_rsvps", change: { response: "maybe" } },
  {
    table: "members",
    change: { joined_on: clubCalendarDate(new Date()) },
  },
];

type ManagementDashboard = {
  readonly todos: readonly { readonly kind: string; readonly count?: number }[];
  readonly club: {
    readonly attendance: { readonly percent: number };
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
  const service = createServiceRoleClient(process.env);
  const { a, b } = clubs;

  async function setSeasonStart(startsOn: string | null): Promise<void> {
    const failure = await describeSupabaseFailure(
      "cambiar el inicio de temporada",
      () =>
        service
          .from("clubs")
          .update({ season_starts_on: startsOn })
          .in("id", [a.id, b.id]),
    );
    expect(failure).toBeNull();
  }

  // Sin fecha propia la temporada empieza el 1 de enero, y en la primera
  // semana del año el entrenamiento sembrado quedaría en la anterior.
  beforeAll(() =>
    setSeasonStart(
      addClubDays(clubCalendarDate(new Date()), -SEASON_STARTED_DAYS_AGO),
    ),
  );
  afterAll(() => setSeasonStart(null));

  /** Cambia las filas de B, corre `run` y las devuelve como estaban. */
  async function withChangesInB(run: () => Promise<void>): Promise<void> {
    const original = await Promise.all(
      CHANGES_IN_B.map(async ({ table }) => ({
        table,
        rows: await readRowsAsService(service, table, {
          column: "club_id",
          value: b.id,
        }),
      })),
    );
    await runWithCleanup(
      async () => {
        for (const { table, change } of CHANGES_IN_B) {
          const failure = await describeSupabaseFailure(
            `cambiar ${table}`,
            () => service.from(table).update(change).eq("club_id", b.id),
          );
          expect(failure).toBeNull();
        }
        await run();
      },
      async () => {
        const failures: (string | null)[] = [];
        for (const { table, rows } of original) {
          failures.push(
            await describeSupabaseFailure(`devolver ${table}`, () =>
              service.from(table).upsert([...rows]),
            ),
          );
        }
        return failures.find((failure) => failure !== null) ?? null;
      },
      "No se pudo devolver B a como estaba",
    );
  }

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
      const answer = await expectClubsIntact(service, [b], () =>
        expectSameAnswerAsUnknown(withoutSignatures(clientOf(appUrl, a, key)), {
          attacker,
          foreign: b.id,
          requestFor: (clubId) => ({
            method: "GET",
            path: `${DASHBOARD}?clubId=${clubId}`,
          }),
        }),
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
    // Otro archivo de la suite marca la visita de este mismo Coach.
    const failure = await describeSupabaseFailure(
      "olvidar la visita del Coach a las noticias",
      () =>
        service
          .from("members")
          .update({ news_seen_at: null })
          .eq("user_id", a.members.coach.userId),
    );
    expect(failure).toBeNull();

    const { club } = await readDashboard<ManagementDashboard>(a, "coach");

    expect(club.unreadNews.count).toBe(rowCounts.a.news_posts);
  });

  it("GET no mueve ningún número de A cuando cambian los de B", async () => {
    const readAs = (club: TestClub, key: AttackerKey) =>
      ask(withoutSignatures(clientOf(appUrl, club, key)), {
        method: "GET",
        path: DASHBOARD,
      });
    const readAll = () =>
      Promise.all(
        ACTIVE_ATTACKERS.map(async ({ key }) => [key, await readAs(a, key)]),
      );
    const before = await readAll();
    const foreignBefore = await readAs(b, "admin");
    // Con asistencia en A: si no, "sin datos" seguiría igual pase lo que pase.
    const { club } = await readDashboard<ManagementDashboard>(a, "admin");
    expect(club.attendance.percent).toBe(100);

    await withChangesInB(async () => {
      expect(await readAs(b, "admin")).not.toEqual(foreignBefore);
      expect(await readAll()).toEqual(before);
    });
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
