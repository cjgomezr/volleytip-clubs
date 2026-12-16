// @vitest-environment node
import { beforeAll, describe, expect, it } from "vitest";
import { createServiceRoleClient } from "@/lib/supabase/service-client";
import {
  ask,
  type AttackerKey,
  clientOf,
  dataOf,
} from "../support/cross-club-attack";
import {
  expectUnmovedByForeignChange,
  findTraining,
  type ForeignIdAttack,
  itAnswersAsUnknown,
  itListsNothingForeign,
} from "../support/cross-club-cases";
import { describeWithTwoClubs } from "../support/two-clubs-context";

/** La agenda de B, atacada por la API desde cada rol de A (#13). Crear y
 * gestionar eventos está en `events-manage.isolation.test.ts`. */

const EVENTS = "/api/v1/events";
const PAST_EVENTS = `${EVENTS}?period=past`;
/** La Player recibe 403 en la frontera. */
const VIDEO_POSTERS: readonly AttackerKey[] = ["admin", "coach", "committee"];
/** Los eventos de A van a su grupo, y el Coach no está en él. */
const OUT_OF_AUDIENCE: readonly AttackerKey[] = ["coach"];

/** El cursor de la página que sigue a un evento. Es opaco para quien usa la
 * API, pero cualquiera puede fabricarlo con el id que quiera. */
function cursorAfter(eventId: string, startsAt: Date): string {
  return Buffer.from(
    JSON.stringify({ startsAt: startsAt.toISOString(), id: eventId }),
  ).toString("base64url");
}

type Agenda = {
  readonly events: readonly {
    readonly id: string;
    readonly goingCount: number;
  }[];
};

describeWithTwoClubs("events", ({ clubs, appUrl }) => {
  const service = createServiceRoleClient(process.env);
  const run = { service, clubs, appUrl };
  const { a, b } = clubs;
  let ownPastId: string;
  let ownUpcomingId: string;
  let foreignPastId: string;
  let foreignUpcomingId: string;

  beforeAll(async () => {
    const own = { audience: "groups" } as const;
    const foreign = { audience: "all" } as const;
    ownPastId = await findTraining(service, a, { ...own, when: "past" });
    ownUpcomingId = await findTraining(service, a, {
      ...own,
      when: "upcoming",
    });
    foreignPastId = await findTraining(service, b, {
      ...foreign,
      when: "past",
    });
    foreignUpcomingId = await findTraining(service, b, {
      ...foreign,
      when: "upcoming",
    });
  });

  describe("listados", () => {
    itListsNothingForeign(run, [
      { name: "events", pathOf: () => EVENTS },
      { name: "events?period=past", pathOf: () => PAST_EVENTS },
      {
        name: "events?cursor= con un evento de B",
        pathOf: () =>
          `${EVENTS}?cursor=${cursorAfter(foreignUpcomingId, new Date(0))}`,
      },
      {
        name: "events?period=past&cursor= con un evento de B",
        pathOf: () =>
          `${PAST_EVENTS}&cursor=${cursorAfter(foreignPastId, new Date())}`,
      },
      {
        name: "events/[id]",
        pathOf: () => `${EVENTS}/${ownUpcomingId}`,
        hiddenFrom: OUT_OF_AUDIENCE,
      },
      {
        name: "events/[id] de una serie",
        pathOf: () => `${EVENTS}/${ownPastId}`,
        hiddenFrom: OUT_OF_AUDIENCE,
      },
      {
        name: "events/[id]/team",
        pathOf: () => `${EVENTS}/${ownPastId}/team`,
        hiddenFrom: OUT_OF_AUDIENCE,
      },
    ]);

    it.each([
      { path: EVENTS, idOf: () => ownUpcomingId, goingCount: 1 },
      { path: PAST_EVENTS, idOf: () => ownPastId, goingCount: 0 },
    ])(
      "GET $path trae al Admin de A sólo el evento de A, con su cuenta",
      async ({ path, idOf, goingCount }) => {
        const answer = await ask(clientOf(appUrl, a, "admin"), {
          method: "GET",
          path,
        });

        const { events } = dataOf<Agenda>(answer);
        expect(
          events.map((event) => ({
            id: event.id,
            goingCount: event.goingCount,
          })),
        ).toEqual([{ id: idOf(), goingCount }]);
      },
    );

    it("GET events no mueve las cuentas de A cuando cambian las respuestas de B", async () => {
      const request = { method: "GET", path: EVENTS } as const;

      await expectUnmovedByForeignChange(service, b, {
        table: "event_rsvps",
        change: { response: "maybe" },
        own: { client: clientOf(appUrl, a, "admin"), request },
        foreign: { client: clientOf(appUrl, b, "admin"), request },
      });
    });
  });

  describe("identificador de otro club", () => {
    const refusal = { status: 404, proof: "El evento no existe." };
    const attacks: readonly Omit<ForeignIdAttack, "refusal">[] = [
      {
        name: "GET events/[id]",
        foreignId: () => foreignUpcomingId,
        requestFor: (id) => ({ method: "GET", path: `${EVENTS}/${id}` }),
      },
      {
        // El pasado es el que tiene equipos publicados.
        name: "GET events/[id]/team",
        foreignId: () => foreignPastId,
        requestFor: (id) => ({ method: "GET", path: `${EVENTS}/${id}/team` }),
      },
      {
        name: "PUT events/[id]/rsvp",
        foreignId: () => foreignUpcomingId,
        requestFor: (id) => ({
          method: "PUT",
          path: `${EVENTS}/${id}/rsvp`,
          body: { response: "yes" },
        }),
      },
      {
        name: "PUT events/[id]/video",
        foreignId: () => foreignUpcomingId,
        requestFor: (id) => ({
          method: "PUT",
          path: `${EVENTS}/${id}/video`,
          body: { url: "https://youtu.be/aislamiento" },
        }),
        reachableBy: VIDEO_POSTERS,
      },
      {
        name: "DELETE events/[id]/video",
        foreignId: () => foreignUpcomingId,
        requestFor: (id) => ({
          method: "DELETE",
          path: `${EVENTS}/${id}/video`,
        }),
        reachableBy: VIDEO_POSTERS,
      },
    ];

    itAnswersAsUnknown(
      run,
      attacks.map((attack) => ({ ...attack, refusal })),
    );
  });
});
