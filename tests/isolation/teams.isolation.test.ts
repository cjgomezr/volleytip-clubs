// @vitest-environment node
import { beforeAll, describe, expect, it } from "vitest";
import { createServiceRoleClient } from "@/lib/supabase/service-client";
import {
  type ApiRequest,
  ask,
  type AttackerKey,
  clientOf,
  dataOf,
} from "../support/cross-club-attack";
import {
  findTraining,
  itAnswersAsUnknown,
  itListsNothingForeign,
} from "../support/cross-club-cases";
import { describeWithTwoClubs } from "../support/two-clubs-context";

/** Los equipos de B, atacados por la API desde cada rol de A (#13). */

const TEAMS = "/api/v1/teams";
/** Committee y Player reciben 403 en la frontera. */
const BUILDERS: readonly AttackerKey[] = ["admin", "coach"];
const LABELS = {
  a: { name: "Azul", color: "#1C6EA4" },
  b: { name: "Oro", color: "#C99A3E" },
};

describeWithTwoClubs("teams", ({ clubs, appUrl }) => {
  const service = createServiceRoleClient(process.env);
  const run = { service, clubs, appUrl };
  const { a, b } = clubs;
  let ownEventId: string;
  let foreignEventId: string;

  beforeAll(async () => {
    ownEventId = await findTraining(service, a, {
      when: "upcoming",
      audience: "groups",
    });
    foreignEventId = await findTraining(service, b, {
      when: "upcoming",
      audience: "all",
    });
  });

  const readAsCoach = async <Data>(path: string): Promise<Data> =>
    dataOf<Data>(
      await ask(clientOf(appUrl, a, "coach"), { method: "GET", path }),
    );

  describe("listados", () => {
    itListsNothingForeign(run, [
      { name: "teams", pathOf: () => TEAMS, reachableBy: BUILDERS },
      {
        name: "teams/[eventId]",
        pathOf: () => `${TEAMS}/${ownEventId}`,
        reachableBy: BUILDERS,
      },
    ]);

    it("GET teams ofrece sólo el evento de A que se puede armar", async () => {
      const { events } = await readAsCoach<{
        events: readonly { readonly id: string }[];
      }>(TEAMS);

      expect(events.map(({ id }) => id)).toEqual([ownEventId]);
    });

    it("GET teams/[eventId] trae sólo a la Player de A", async () => {
      const { available, maybe } = await readAsCoach<{
        available: readonly { readonly userId: string }[];
        maybe: readonly unknown[];
      }>(`${TEAMS}/${ownEventId}`);

      expect(available.map(({ userId }) => userId)).toEqual([
        a.members.player.userId,
      ]);
      expect(maybe).toEqual([]);
    });
  });

  describe("identificador de otro club", () => {
    const attacks: readonly {
      readonly name: string;
      readonly requestFor: (id: string) => ApiRequest;
    }[] = [
      {
        name: "GET teams/[eventId]",
        requestFor: (id) => ({ method: "GET", path: `${TEAMS}/${id}` }),
      },
      ...[
        { whose: "una Player de A", userId: a.members.player.userId },
        { whose: "una Player de B", userId: b.members.player.userId },
      ].map(({ whose, userId }) => ({
        name: `PUT teams/[eventId] con ${whose}`,
        requestFor: (id: string): ApiRequest => ({
          method: "PUT",
          path: `${TEAMS}/${id}`,
          body: { teams: LABELS, assignments: [{ userId, team: "a" }] },
        }),
      })),
      ...["auto-balance", "publication"].map((action) => ({
        name: `POST teams/[eventId]/${action}`,
        requestFor: (id: string): ApiRequest => ({
          method: "POST",
          path: `${TEAMS}/${id}/${action}`,
        }),
      })),
    ];

    itAnswersAsUnknown(
      run,
      attacks.map((attack) => ({
        ...attack,
        foreignId: () => foreignEventId,
        reachableBy: BUILDERS,
        refusal: { status: 404, proof: "El evento no existe." },
      })),
    );
  });

  describe("identificador de otro club en el cuerpo", () => {
    itAnswersAsUnknown(run, [
      {
        name: "PUT teams/[eventId] de A con un jugador",
        foreignId: () => b.members.player.userId,
        requestFor: (userId) => ({
          method: "PUT",
          path: `${TEAMS}/${ownEventId}`,
          body: {
            teams: LABELS,
            assignments: [
              { userId: a.members.player.userId, team: "a" },
              { userId, team: "b" },
            ],
          },
        }),
        reachableBy: BUILDERS,
        refusal: { status: 422, proof: "team_player_outside_squad" },
      },
    ]);
  });
});
