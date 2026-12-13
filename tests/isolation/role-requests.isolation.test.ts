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
  OUTSIDERS,
} from "../support/cross-club-attack";
import { readRowsAsService } from "../support/direct-session";
import { describeSupabaseFailure } from "../support/supabase-retry";
import type { TestClub } from "../support/two-clubs";
import { describeWithTwoClubs } from "../support/two-clubs-context";

/** Las solicitudes de rol de B, atacadas por la API desde cada rol de A (#11). */

const ROLE_REQUESTS = "/api/v1/role-requests";
const PENDING = `${ROLE_REQUESTS}?status=pending`;

const ADMIN_ONLY: readonly AttackerKey[] = ["admin"];
/** Lo que recibe quien pide ser Committee: la Player ya tiene una pendiente,
 * la Committee ya lo es y un Admin no tiene nada que pedir. */
const REFUSALS = [
  { key: "player", attacker: "Player", status: 409 },
  { key: "committee", attacker: "Committee", status: 422 },
  { key: "admin", attacker: "Admin", status: 422 },
  ...OUTSIDERS.map((outsider) => ({ ...outsider, status: 401 })),
] as const;

describeWithTwoClubs("role-requests", ({ clubs, appUrl }) => {
  const service = createServiceRoleClient(process.env);
  const { a, b } = clubs;
  const asMemberOfA = (key: AttackerKey) => clientOf(appUrl, a, key);

  async function requestIdsOf(club: TestClub): Promise<readonly string[]> {
    const rows = await readRowsAsService(service, "role_requests", {
      column: "club_id",
      value: club.id,
    });
    return rows.map(({ id }) => String(id));
  }

  describe("listados", () => {
    it.each(ATTACKERS)(
      "GET role-requests no enseña nada de B al $attacker de A",
      async ({ key, attacker }) => {
        const answer = await ask(asMemberOfA(key), {
          method: "GET",
          path: PENDING,
        });

        expect(answer.status).toBe(expectedStatus(key, 200, ADMIN_ONLY));
        expectNoTraceOf(b, answer, `GET ${PENDING} como ${attacker}`);
      },
    );

    it("GET role-requests devuelve al Admin de A justo las pendientes de A", async () => {
      const answer = await ask(asMemberOfA("admin"), {
        method: "GET",
        path: PENDING,
      });

      const { requests } = dataOf<{ requests: { id: string }[] }>(answer);
      expect(requests.map(({ id }) => id).sort()).toEqual(
        [...(await requestIdsOf(a))].sort(),
      );
    });

    it("un club recién creado no cambia la lista de A", async () => {
      await expectUnchangedByNewClub([
        {
          client: asMemberOfA("admin"),
          request: { method: "GET", path: PENDING },
        },
      ]);
    });
  });

  describe("[id]/decision · identificador de otro club", () => {
    let foreignRequestId: string;

    beforeAll(async () => {
      foreignRequestId = await findSeededId(service, "role_requests", b);
    });

    it.each(
      ["approved", "rejected"].flatMap((decision) =>
        ATTACKERS.map((attacker) => ({ ...attacker, decision })),
      ),
    )(
      "POST con $decision no distingue una solicitud de B de una inventada ante el $attacker de A",
      async ({ key, attacker, decision }) => {
        const answer = await expectClubsIntact(service, [a, b], () =>
          expectSameAnswerAsUnknown(asMemberOfA(key), {
            attacker,
            foreign: foreignRequestId,
            requestFor: (id) => ({
              method: "POST",
              path: `${ROLE_REQUESTS}/${id}/decision`,
              body: { decision },
            }),
          }),
        );

        expect(answer.status, answer.body).toBe(
          expectedStatus(key, 404, ADMIN_ONLY),
        );
        if (key === "admin") {
          expect(answer.body).toContain("en tu club");
        }
      },
    );
  });

  describe("identificador de otro club en el cuerpo", () => {
    const { coach } = a.members;

    /** Las filas que deja en A una solicitud que sí se crea. */
    afterEach(async () => {
      const failures = [
        await describeSupabaseFailure("borrar la solicitud de la Coach", () =>
          service.from("role_requests").delete().eq("user_id", coach.userId),
        ),
        await describeSupabaseFailure("borrar los avisos de la solicitud", () =>
          service
            .from("notifications")
            .delete()
            .eq("club_id", a.id)
            .eq("type", "role_request_received"),
        ),
      ];
      expect(failures).toEqual([null, null]);
    });

    it("POST role-requests a nombre de un socio de B sólo pide para quien llama", async () => {
      const answer = await expectClubsIntact(service, [b], () =>
        ask(asMemberOfA("coach"), {
          method: "POST",
          path: ROLE_REQUESTS,
          body: {
            requestedRole: "Committee",
            userId: b.members.coach.userId,
            clubId: b.id,
          },
        }),
      );

      const { id } = dataOf<{ id: string }>(answer);
      const [created] = await readRowsAsService(service, "role_requests", {
        column: "id",
        value: id,
      });
      expect(created).toMatchObject({ club_id: a.id, user_id: coach.userId });
      expectNoTraceOf(b, answer, `POST ${ROLE_REQUESTS} como Coach`);
    });

    it("POST role-requests avisa al Admin de A y a nadie de B", async () => {
      await ask(asMemberOfA("coach"), {
        method: "POST",
        path: ROLE_REQUESTS,
        body: { requestedRole: "Committee" },
      });

      const { data, error } = await service
        .from("notifications")
        .select("club_id, user_id")
        .eq("type", "role_request_received")
        .in("club_id", [a.id, b.id]);
      expect(error).toBeNull();
      expect(data).toEqual([
        { club_id: a.id, user_id: a.members.admin.userId },
      ]);
    });

    it.each(REFUSALS)(
      "POST role-requests con el id de un socio de B responde $status al $attacker de A",
      async ({ key, attacker, status }) => {
        const answer = await expectClubsIntact(service, [a, b], () =>
          ask(asMemberOfA(key), {
            method: "POST",
            path: ROLE_REQUESTS,
            body: {
              requestedRole: "Committee",
              userId: b.members.coach.userId,
            },
          }),
        );

        expect(answer.status, answer.body).toBe(status);
        expectNoTraceOf(b, answer, `POST ${ROLE_REQUESTS} como ${attacker}`);
      },
    );
  });
});
