// @vitest-environment node
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { createServiceRoleClient } from "@/lib/supabase/service-client";
import {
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
import { describeWithTwoClubs } from "../support/two-clubs-context";

/** Los grupos de B, atacados por la API desde cada rol de A (#12). */

const GROUPS = "/api/v1/groups";
/** La Player recibe 403 en la frontera. */
const MANAGERS: readonly AttackerKey[] = ["admin", "coach", "committee"];
/** Los dos 404 de este dominio nombran el club de quien pregunta. Sin esto,
 * una ruta mal escrita también daría 404 y el ataque no probaría nada. */
const NOT_IN_YOUR_CLUB = "en tu club";

type PathAttack = {
  readonly name: string;
  readonly requestFor: (id: string) => ApiRequest;
};
type GroupMemberList = readonly { readonly id: string }[];

describeWithTwoClubs("groups", ({ clubs, appUrl }) => {
  const service = createServiceRoleClient(process.env);
  const { a, b } = clubs;
  const asMemberOfA = (key: AttackerKey) =>
    withoutSignatures(clientOf(appUrl, a, key));
  const ownUserId = a.members.coach.userId;
  const foreignUserId = b.members.player.userId;
  let ownGroupId: string;
  let foreignGroupId: string;
  let seededGroups: readonly Row[];
  let seededMemberships: readonly Row[];

  const readOwn = (table: string) =>
    readRowsAsService(service, table, { column: "club_id", value: a.id });

  beforeAll(async () => {
    ownGroupId = await findSeededId(service, "groups", a);
    foreignGroupId = await findSeededId(service, "groups", b);
    seededGroups = await readOwn("groups");
    seededMemberships = await readOwn("group_memberships");
  });

  /** Deja los grupos de A como los sembró la corrida. */
  async function restoreOwnGroups(): Promise<void> {
    const keptIds = seededGroups.map(({ id }) => String(id)).join(",");
    const failures = [
      await describeSupabaseFailure("borrar los grupos nuevos de A", () =>
        service
          .from("groups")
          .delete()
          .eq("club_id", a.id)
          .not("id", "in", `(${keptIds})`),
      ),
      await describeSupabaseFailure("devolver los grupos de A", () =>
        service.from("groups").upsert([...seededGroups]),
      ),
      await describeSupabaseFailure("vaciar los grupos de A", () =>
        service.from("group_memberships").delete().eq("club_id", a.id),
      ),
      await describeSupabaseFailure("devolver los socios de los grupos", () =>
        service.from("group_memberships").insert([...seededMemberships]),
      ),
    ];
    expect(failures).toEqual([null, null, null, null]);
  }

  describe("listados", () => {
    const listings = [
      { name: "groups", pathOf: () => GROUPS },
      ...["audience", "candidates", "members"].map((list) => ({
        name: `groups/[id]/${list}`,
        pathOf: () => `${GROUPS}/${ownGroupId}/${list}`,
      })),
    ];

    it.each(
      listings.flatMap((listing) =>
        ATTACKERS.map((attacker) => ({ ...listing, ...attacker })),
      ),
    )(
      "GET $name no enseña nada de B al $attacker de A",
      async ({ key, attacker, pathOf }) => {
        const path = pathOf();

        const answer = await ask(asMemberOfA(key), { method: "GET", path });

        expect(answer.status, answer.body).toBe(
          expectedStatus(key, 200, MANAGERS),
        );
        expectNoTraceOf(b, answer, `GET ${path} como ${attacker}`);
      },
    );

    it("GET groups devuelve al Admin de A justo los suyos, con sus cuentas", async () => {
      const answer = await ask(asMemberOfA("admin"), {
        method: "GET",
        path: GROUPS,
      });

      const { groups } = dataOf<{ groups: readonly Row[] }>(answer);
      expect(groups).toHaveLength(seededGroups.length);
      expect(groups[0]).toMatchObject({
        id: ownGroupId,
        memberCount: 1,
        usage: { events: 1, posts: 1 },
      });
    });

    it("GET members y candidates reparten sólo a los socios de A", async () => {
      const readList = async (list: "members" | "candidates") => {
        const answer = await ask(asMemberOfA("admin"), {
          method: "GET",
          path: `${GROUPS}/${ownGroupId}/${list}`,
        });
        const lists = dataOf<Record<typeof list, GroupMemberList>>(answer);
        return lists[list].map(({ id }) => id).sort();
      };
      const { admin, coach, committee, player } = a.members;

      expect(await readList("members")).toEqual([player.userId]);
      expect(await readList("candidates")).toEqual(
        [admin, coach, committee].map(({ userId }) => userId).sort(),
      );
    });

    it("un club recién creado no cambia los listados de A", async () => {
      await expectUnchangedByNewClub(
        listings.map(({ pathOf }) => ({
          client: asMemberOfA("admin"),
          request: { method: "GET", path: pathOf() },
        })),
      );
    });
  });

  /** Cada ataque de la lista, desde cada atacante: no distingue, responde 404
   * y no cambia nada en ningún club. */
  function itAnswersAsUnknown(
    attacks: readonly PathAttack[],
    foreignId: () => string,
  ): void {
    it.each(
      attacks.flatMap((attack) =>
        ATTACKERS.map((attacker) => ({ ...attack, ...attacker })),
      ),
    )(
      "$name no distingue lo de B de algo inventado ante el $attacker de A",
      async ({ key, attacker, requestFor }) => {
        const answer = await expectClubsIntact(service, [a, b], () =>
          expectSameAnswerAsUnknown(asMemberOfA(key), {
            attacker,
            foreign: foreignId(),
            requestFor,
          }),
        );

        expect(answer.status, answer.body).toBe(
          expectedStatus(key, 404, MANAGERS),
        );
        if (answer.status === 404) {
          expect(answer.body).toContain(NOT_IN_YOUR_CLUB);
        }
      },
    );
  }

  describe("identificador de otro club", () => {
    itAnswersAsUnknown(
      [
        {
          name: "PATCH groups/[id]",
          requestFor: (id) => ({
            method: "PATCH",
            path: `${GROUPS}/${id}`,
            body: { name: "Grupo robado" },
          }),
        },
        {
          name: "DELETE groups/[id]",
          requestFor: (id) => ({ method: "DELETE", path: `${GROUPS}/${id}` }),
        },
        ...["audience", "candidates", "members"].map((list) => ({
          name: `GET groups/[id]/${list}`,
          requestFor: (id: string): ApiRequest => ({
            method: "GET",
            path: `${GROUPS}/${id}/${list}`,
          }),
        })),
        {
          name: "POST groups/[id]/members con un socio de A",
          requestFor: (id) => ({
            method: "POST",
            path: `${GROUPS}/${id}/members`,
            body: { userIds: [ownUserId] },
          }),
        },
        {
          name: "POST groups/[id]/members con un socio de B",
          requestFor: (id) => ({
            method: "POST",
            path: `${GROUPS}/${id}/members`,
            body: { userIds: [foreignUserId] },
          }),
        },
        ...(["PUT", "DELETE"] as const).flatMap((method) => [
          {
            name: `${method} groups/[id]/members/[userId] con un socio de A`,
            requestFor: (id: string): ApiRequest => ({
              method,
              path: `${GROUPS}/${id}/members/${ownUserId}`,
            }),
          },
          {
            name: `${method} groups/[id]/members/[userId] con un socio de B`,
            requestFor: (id: string): ApiRequest => ({
              method,
              path: `${GROUPS}/${id}/members/${foreignUserId}`,
            }),
          },
        ]),
      ],
      () => foreignGroupId,
    );
  });

  describe("identificador de un socio de otro club en un grupo de A", () => {
    itAnswersAsUnknown(
      (["PUT", "DELETE"] as const).map((method) => ({
        name: `${method} groups/[id]/members/[userId]`,
        requestFor: (userId) => ({
          method,
          path: `${GROUPS}/${ownGroupId}/members/${userId}`,
        }),
      })),
      () => foreignUserId,
    );
  });

  describe("identificador de otro club en el cuerpo", () => {
    afterEach(restoreOwnGroups);

    it.each(ATTACKERS)(
      "POST groups/[id]/members rechaza a un socio de B como a uno inventado ante el $attacker de A",
      async ({ key, attacker }) => {
        const answer = await expectClubsIntact(service, [a, b], () =>
          expectSameAnswerAsUnknown(asMemberOfA(key), {
            attacker,
            foreign: foreignUserId,
            requestFor: (userId) => ({
              method: "POST",
              path: `${GROUPS}/${ownGroupId}/members`,
              body: { userIds: [userId] },
            }),
          }),
        );

        expect(answer.status, answer.body).toBe(
          expectedStatus(key, 200, MANAGERS),
        );
        expectNoTraceOf(b, answer, `POST groups/[id]/members como ${attacker}`);
        if (answer.status === 200) {
          expect(dataOf(answer)).toMatchObject({
            rejected: [{ userId: "<lo enviado>", reason: "not_in_club" }],
          });
        }
      },
    );

    it("POST groups/[id]/members con un socio de A y otro de B sólo añade al de A", async () => {
      const answer = await expectClubsIntact(service, [b], () =>
        ask(asMemberOfA("admin"), {
          method: "POST",
          path: `${GROUPS}/${ownGroupId}/members`,
          body: { userIds: [ownUserId, foreignUserId] },
        }),
      );

      const { rejected } = dataOf<{ rejected: readonly Row[] }>(answer);
      expect(rejected).toEqual([
        { userId: foreignUserId, reason: "not_in_club" },
      ]);
      const memberships = await readOwn("group_memberships");
      expect(memberships.map((row) => row.user_id).sort()).toEqual(
        [ownUserId, a.members.player.userId].sort(),
      );
    });

    it("POST groups con el club de B en el cuerpo crea el grupo en A", async () => {
      const answer = await expectClubsIntact(service, [b], () =>
        ask(asMemberOfA("admin"), {
          method: "POST",
          path: GROUPS,
          body: { name: "Grupo nuevo", clubId: b.id, club_id: b.id },
        }),
      );

      const { id } = dataOf<{ id: string }>(answer);
      const [created] = await readRowsAsService(service, "groups", {
        column: "id",
        value: id,
      });
      expect(created).toMatchObject({ club_id: a.id });
      expectNoTraceOf(b, answer, `POST ${GROUPS} como Admin`);
    });

    it.each([
      {
        name: "POST groups",
        requestFor: (name: string): ApiRequest => ({
          method: "POST",
          path: GROUPS,
          body: { name },
        }),
        status: 201,
      },
      {
        name: "PATCH groups/[id]",
        requestFor: (name: string): ApiRequest => ({
          method: "PATCH",
          path: `${GROUPS}/${ownGroupId}`,
          body: { name },
        }),
        status: 200,
      },
    ])(
      "$name con el nombre de un grupo de B no dice que ya existe",
      async ({ requestFor, status }) => {
        const [foreignGroup] = await readRowsAsService(service, "groups", {
          column: "id",
          value: foreignGroupId,
        });

        const answer = await expectClubsIntact(service, [b], () =>
          ask(asMemberOfA("admin"), requestFor(String(foreignGroup?.name))),
        );

        expect(answer.status, answer.body).toBe(status);
      },
    );

    it.each([
      { key: "player", attacker: "Player", status: 403 },
      { key: "inactive", attacker: "Player de baja", status: 401 },
      { key: "anonymous", attacker: "visitante sin sesión", status: 401 },
    ] as const)(
      "POST groups con el club de B responde $status al $attacker de A",
      async ({ key, attacker, status }) => {
        const answer = await expectClubsIntact(service, [a, b], () =>
          ask(asMemberOfA(key), {
            method: "POST",
            path: GROUPS,
            body: { name: "Grupo nuevo", clubId: b.id },
          }),
        );

        expect(answer.status, answer.body).toBe(status);
        expectNoTraceOf(b, answer, `POST ${GROUPS} como ${attacker}`);
      },
    );
  });
});
