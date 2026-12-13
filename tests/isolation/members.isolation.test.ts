// @vitest-environment node
import { beforeAll, describe, expect, it } from "vitest";
import { createServiceRoleClient } from "@/lib/supabase/service-client";
import {
  type ApiRequest,
  ask,
  ATTACKERS,
  type AttackerKey,
  clientOf,
  dataOf,
  expectClubsIntact,
  expectNoTraceOf,
  expectSameAnswerAsUnknown,
  expectUnchangedByNewClub,
  OUTSIDERS,
} from "../support/cross-club-attack";
import { readRowsAsService } from "../support/direct-session";
import { describeWithTwoClubs } from "../support/two-clubs-context";
import type { ClubMemberKey } from "../support/two-clubs-dataset";
import { expectIsolated } from "./known-leaks";

/** Los socios de B, atacados por la API desde cada rol de A (#11). */

const MEMBERS = "/api/v1/members";
/** Todos los 404 de socio y de grupo nombran el club de quien pregunta. Sin
 * esto, una ruta mal escrita también daría 404 y el ataque no probaría nada. */
const NOT_IN_YOUR_CLUB = "en tu club";
const DATE_OF_BIRTH = "1994-03-02";
const AUF = { aufNumber: "AUF-ROBADO", aufExpiry: null };

type MemberAttack = {
  readonly name: string;
  readonly target: ClubMemberKey;
  readonly requestFor: (userId: string) => ApiRequest;
  /** Los roles que pasan de la frontera y reciben el 404; los demás, 403. */
  readonly reachableBy: readonly AttackerKey[];
};

const ADMIN_ONLY: readonly AttackerKey[] = ["admin"];
const MEMBER_ATTACKS: readonly MemberAttack[] = [
  {
    name: "POST members/[id]/invitation",
    target: "player",
    requestFor: (id) => ({
      method: "POST",
      path: `${MEMBERS}/${id}/invitation`,
    }),
    reachableBy: ADMIN_ONLY,
  },
  {
    name: "POST members/[id]/membership-waiver",
    target: "player",
    requestFor: (id) => ({
      method: "POST",
      path: `${MEMBERS}/${id}/membership-waiver`,
      body: { reason: "Beca" },
    }),
    reachableBy: ADMIN_ONLY,
  },
  {
    name: "DELETE members/[id]/membership-waiver",
    target: "player",
    requestFor: (id) => ({
      method: "DELETE",
      path: `${MEMBERS}/${id}/membership-waiver`,
    }),
    reachableBy: ADMIN_ONLY,
  },
  {
    name: "GET members/[id]/record",
    target: "player",
    requestFor: (id) => ({ method: "GET", path: `${MEMBERS}/${id}/record` }),
    reachableBy: ["admin", "coach", "committee"],
  },
  {
    name: "PATCH members/[id]/record",
    target: "player",
    requestFor: (id) => ({
      method: "PATCH",
      path: `${MEMBERS}/${id}/record`,
      body: {
        ...AUF,
        groupIds: [],
        dateOfBirth: "1990-01-01",
        phone: null,
        emergencyContact: null,
      },
    }),
    reachableBy: ADMIN_ONLY,
  },
  {
    name: "POST members/[id]/record/auf-verification",
    target: "player",
    requestFor: (id) => ({
      method: "POST",
      path: `${MEMBERS}/${id}/record/auf-verification`,
      body: AUF,
    }),
    reachableBy: ADMIN_ONLY,
  },
  {
    name: "PATCH members/[id]/role",
    target: "player",
    requestFor: (id) => ({
      method: "PATCH",
      path: `${MEMBERS}/${id}/role`,
      body: { role: "Coach" },
    }),
    reachableBy: ADMIN_ONLY,
  },
  {
    name: "PATCH members/[id]/status (baja)",
    target: "player",
    requestFor: (id) => ({
      method: "PATCH",
      path: `${MEMBERS}/${id}/status`,
      body: { status: "inactive" },
    }),
    reachableBy: ADMIN_ONLY,
  },
  {
    name: "PATCH members/[id]/status (reactivar)",
    target: "inactive",
    requestFor: (id) => ({
      method: "PATCH",
      path: `${MEMBERS}/${id}/status`,
      body: { status: "active" },
    }),
    reachableBy: ADMIN_ONLY,
  },
];

function expectedStatus(
  key: AttackerKey,
  reachableBy: readonly AttackerKey[],
  reachedStatus: number,
): number {
  if (OUTSIDERS.some((outsider) => outsider.key === key)) {
    return 401;
  }
  return reachableBy.includes(key) ? reachedStatus : 403;
}

describeWithTwoClubs("members", ({ clubs, appUrl }) => {
  const service = createServiceRoleClient(process.env);
  const { a, b } = clubs;
  const asMemberOfA = (key: AttackerKey) => clientOf(appUrl, a, key);
  const asAdmin = asMemberOfA("admin");
  const foreignIds = { group: "", position: "" };
  let ownGroupId: string;

  async function firstId(table: string, clubId: string): Promise<string> {
    const [row] = await readRowsAsService(service, table, {
      column: "club_id",
      value: clubId,
    });
    return String(row?.id);
  }

  beforeAll(async () => {
    foreignIds.group = await firstId("groups", b.id);
    foreignIds.position = await firstId("club_positions", b.id);
    ownGroupId = await firstId("groups", a.id);
  });

  describe("listados", () => {
    it.each(ATTACKERS)(
      "GET members no enseña nada de B al $attacker de A",
      async ({ key, attacker }) => {
        const answer = await ask(asMemberOfA(key), {
          method: "GET",
          path: MEMBERS,
        });

        expect(answer.status).toBe(expectedStatus(key, ADMIN_ONLY, 200));
        expectNoTraceOf(b, answer, `GET ${MEMBERS} como ${attacker}`);
      },
    );

    it("GET members devuelve al Admin de A justo a los cinco de A", async () => {
      const answer = await ask(asAdmin, { method: "GET", path: MEMBERS });

      const { members } = dataOf<{ members: { userId: string }[] }>(answer);
      expect(members.map(({ userId }) => userId).sort()).toEqual(
        Object.values(a.members)
          .map(({ userId }) => userId)
          .sort(),
      );
    });

    it.each(ATTACKERS)(
      "GET members/[id]/record de un socio de A no enseña nada de B al $attacker",
      async ({ key, attacker }) => {
        const path = `${MEMBERS}/${a.members.player.userId}/record`;

        const answer = await ask(asMemberOfA(key), { method: "GET", path });

        expect(answer.status).toBe(
          expectedStatus(key, ["admin", "coach", "committee"], 200),
        );
        expectNoTraceOf(b, answer, `GET ${path} como ${attacker}`);
      },
    );

    it("un club recién creado no cambia los listados de A", async () => {
      // La Coach no tiene foto: una dirección firmada cambia en cada petición.
      const record = `${MEMBERS}/${a.members.coach.userId}/record`;

      await expectUnchangedByNewClub(
        [MEMBERS, record].map((path) => ({
          client: asAdmin,
          request: { method: "GET", path },
        })),
      );
    });
  });

  describe("identificador de otro club", () => {
    it.each(
      MEMBER_ATTACKS.flatMap((attack) =>
        ATTACKERS.map((attacker) => ({ ...attack, ...attacker })),
      ),
    )(
      "$name no distingue a un socio de B de uno inventado ante el $attacker de A",
      async ({ key, attacker, target, requestFor, reachableBy }) => {
        const answer = await expectClubsIntact(service, [a, b], () =>
          expectSameAnswerAsUnknown(asMemberOfA(key), {
            attacker,
            foreign: b.members[target].userId,
            requestFor,
          }),
        );

        const status = expectedStatus(key, reachableBy, 404);
        expect(answer.status, answer.body).toBe(status);
        if (status === 404) {
          expect(answer.body).toContain(NOT_IN_YOUR_CLUB);
        }
      },
    );
  });

  describe("identificador de otro club en el cuerpo", () => {
    const newMember = {
      fullName: `Alta cruzada ${a.marker}`,
      email: `alta-${clubs.runId}@example.test`,
    };
    const bodyAttacks: readonly {
      readonly name: string;
      readonly foreign: () => string;
      readonly requestFor: (value: string) => ApiRequest;
      readonly rejectedWith: number;
      readonly mentions: string;
    }[] = [
      {
        name: "POST members con una posición de B",
        foreign: () => foreignIds.position,
        requestFor: (positionId) => ({
          method: "POST",
          path: MEMBERS,
          body: { ...newMember, positionId },
        }),
        rejectedWith: 400,
        mentions: "position_unknown",
      },
      {
        name: "POST members con un grupo de B",
        foreign: () => foreignIds.group,
        requestFor: (groupId) => ({
          method: "POST",
          path: MEMBERS,
          body: { ...newMember, groupIds: [ownGroupId, groupId] },
        }),
        rejectedWith: 404,
        mentions: "group_not_found",
      },
      {
        name: "PATCH members/[id]/record de un socio de A con un grupo de B",
        foreign: () => foreignIds.group,
        requestFor: (groupId) => ({
          method: "PATCH",
          path: `${MEMBERS}/${a.members.coach.userId}/record`,
          body: {
            groupIds: [ownGroupId, groupId],
            dateOfBirth: DATE_OF_BIRTH,
          },
        }),
        rejectedWith: 404,
        mentions: "group_not_found",
      },
      {
        name: "POST members/roles con un socio de B",
        foreign: () => b.members.player.userId,
        requestFor: (userId) => ({
          method: "POST",
          path: `${MEMBERS}/roles`,
          // La Coach de A ya tiene ese rol: si algo cambia, es lo de B.
          body: { userIds: [a.members.coach.userId, userId], role: "Coach" },
        }),
        rejectedWith: 200,
        mentions: '"reason":"not_found"',
      },
    ];

    it.each(
      bodyAttacks.flatMap((attack) =>
        ATTACKERS.map((attacker) => ({ ...attack, ...attacker })),
      ),
    )(
      "$name no sirve de nada al $attacker de A",
      async ({
        key,
        attacker,
        foreign,
        requestFor,
        rejectedWith,
        mentions,
      }) => {
        const answer = await expectClubsIntact(service, [a, b], () =>
          expectSameAnswerAsUnknown(asMemberOfA(key), {
            attacker,
            foreign: foreign(),
            requestFor,
          }),
        );

        expect(answer.status, answer.body).toBe(
          expectedStatus(key, ADMIN_ONLY, rejectedWith),
        );
        if (key === "admin") {
          expect(answer.body).toContain(mentions);
        }
      },
    );

    it("POST members con el correo de un socio de B no dice de quién es ni crea nada", async () => {
      const { email } = b.members.player;

      const answer = await expectClubsIntact(service, [a, b], () =>
        ask(asAdmin, {
          method: "POST",
          path: MEMBERS,
          body: { ...newMember, email },
        }),
      );

      expectNoTraceOf(b, answer, `POST ${MEMBERS} como Admin`);
    });

    it("POST members no revela que el correo de un socio de B ya tiene cuenta", async () => {
      const { email } = b.members.player;

      await expectIsolated(
        "POST /api/v1/members · correo de un socio de otro club",
        async () => {
          const answer = await ask(asAdmin, {
            method: "POST",
            path: MEMBERS,
            body: { ...newMember, email },
          });

          expect(
            answer.body,
            `POST ${MEMBERS} como Admin: la respuesta a un correo de B delata su cuenta`,
          ).not.toContain("email_taken");
        },
      );
    });
  });
});
