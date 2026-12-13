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
  itAnswersAsUnknown,
  itListsNothingForeign,
} from "../support/cross-club-cases";
import { describeWithTwoClubs } from "../support/two-clubs-context";

/** La asistencia de B, atacada por la API desde cada rol de A (#13). */

const ATTENDANCE = "/api/v1/attendance";
const CLUB_RATE = `${ATTENDANCE}/club-rate`;
const SESSIONS = `${ATTENDANCE}/sessions`;
/** Committee y Player reciben 403 en la frontera. */
const ATTENDANCE_TAKERS: readonly AttackerKey[] = ["admin", "coach"];

describeWithTwoClubs("attendance", ({ clubs, appUrl, rowCounts }) => {
  const service = createServiceRoleClient(process.env);
  const run = { service, clubs, appUrl };
  const { a, b } = clubs;
  let ownTrainingId: string;
  let foreignTrainingId: string;

  beforeAll(async () => {
    ownTrainingId = await findTraining(service, a, {
      when: "past",
      audience: "groups",
    });
    foreignTrainingId = await findTraining(service, b, {
      when: "past",
      audience: "all",
    });
  });

  const readAsAdmin = async <Data>(path: string): Promise<Data> =>
    dataOf<Data>(
      await ask(clientOf(appUrl, a, "admin"), { method: "GET", path }),
    );

  describe("listados", () => {
    itListsNothingForeign(run, [
      {
        name: "attendance/club-rate",
        pathOf: () => CLUB_RATE,
        reachableBy: ATTENDANCE_TAKERS,
      },
      {
        name: "attendance/sessions",
        pathOf: () => SESSIONS,
        reachableBy: ATTENDANCE_TAKERS,
      },
      {
        name: "attendance/[eventId]",
        pathOf: () => `${ATTENDANCE}/${ownTrainingId}`,
        reachableBy: ATTENDANCE_TAKERS,
      },
    ]);

    it("GET attendance/club-rate es la tasa de A sola", async () => {
      expect(await readAsAdmin(CLUB_RATE)).toEqual({
        kind: "rate",
        percent: 100,
        records: rowCounts.a.attendance_records,
      });
    });

    it("GET attendance/club-rate no se mueve cuando cambia la asistencia de B", async () => {
      const request = { method: "GET", path: CLUB_RATE } as const;

      await expectUnmovedByForeignChange(service, b, {
        table: "attendance_records",
        change: { status: "absent" },
        own: { client: clientOf(appUrl, a, "admin"), request },
        foreign: { client: clientOf(appUrl, b, "admin"), request },
      });
    });

    it("GET attendance/sessions devuelve sólo la sesión pasada de A, con sus totales", async () => {
      const { sessions } = await readAsAdmin<{ sessions: unknown }>(SESSIONS);

      expect(sessions).toEqual([
        expect.objectContaining({
          eventId: ownTrainingId,
          hasSheet: true,
          totals: { present: 1, late: 0, absent: 0 },
        }),
      ]);
    });

    it("GET attendance/[eventId] trae sólo a la Player de A", async () => {
      const { members } = await readAsAdmin<{
        members: readonly { readonly userId: string }[];
      }>(`${ATTENDANCE}/${ownTrainingId}`);

      expect(members.map(({ userId }) => userId)).toEqual([
        a.members.player.userId,
      ]);
    });
  });

  describe("identificador de otro club", () => {
    const refusal = { status: 404, proof: "El evento no existe." };

    itAnswersAsUnknown(run, [
      {
        name: "GET attendance/[eventId]",
        foreignId: () => foreignTrainingId,
        requestFor: (id) => ({ method: "GET", path: `${ATTENDANCE}/${id}` }),
        reachableBy: ATTENDANCE_TAKERS,
        refusal,
      },
      ...[
        { whose: "una Player de A", userId: a.members.player.userId },
        { whose: "una Player de B", userId: b.members.player.userId },
      ].map(({ whose, userId }) => ({
        name: `PUT attendance/[eventId] con ${whose}`,
        foreignId: () => foreignTrainingId,
        requestFor: (id: string) => ({
          method: "PUT" as const,
          path: `${ATTENDANCE}/${id}`,
          body: { records: [{ userId, status: "absent" }] },
        }),
        reachableBy: ATTENDANCE_TAKERS,
        refusal,
      })),
    ]);
  });

  describe("identificador de otro club en el cuerpo", () => {
    itAnswersAsUnknown(run, [
      {
        name: "PUT attendance/[eventId] con un socio en la hoja de A",
        foreignId: () => b.members.player.userId,
        requestFor: (userId) => ({
          method: "PUT",
          path: `${ATTENDANCE}/${ownTrainingId}`,
          body: {
            records: [
              { userId: a.members.player.userId, status: "present" },
              { userId, status: "present" },
            ],
          },
        }),
        reachableBy: ATTENDANCE_TAKERS,
        refusal: { status: 422, proof: "attendance_member_outside_sheet" },
      },
    ]);
  });
});
