// @vitest-environment node
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { createServiceRoleClient } from "@/lib/supabase/service-client";
import {
  type ApiRequest,
  ask,
  type AttackerKey,
  clientOf,
  dataOf,
  expectNoTraceOf,
  findSeededId,
} from "../support/cross-club-attack";
import {
  expectNothingWritten,
  expectUnmovedByForeignChange,
  itAnswersAsUnknown,
  itListsNothingForeign,
  rememberSeededRows,
} from "../support/cross-club-cases";
import { readRowsAsService, type Row } from "../support/direct-session";
import type { TestClub } from "../support/two-clubs";
import { describeWithTwoClubs } from "../support/two-clubs-context";

/** Las evaluaciones y las categorías de B, atacadas por la API desde cada rol
 * de A (#13). */

const EVALUATIONS = "/api/v1/evaluations";
const CATEGORIES = `${EVALUATIONS}/categories`;
/** Committee y Player reciben 403 en la frontera. */
const EVALUATORS: readonly AttackerKey[] = ["admin", "coach"];

type Category = { readonly id: string; readonly name: string };
type Evaluation = {
  readonly isCurrent: boolean;
  readonly ratings: readonly { readonly categoryId: string }[];
};

describeWithTwoClubs("evaluations", ({ clubs, appUrl }) => {
  const service = createServiceRoleClient(process.env);
  const run = { service, clubs, appUrl };
  const { a, b } = clubs;
  const asCoachOfA = (request: ApiRequest) =>
    ask(clientOf(appUrl, a, "coach"), request);
  let foreignCategoryId: string;
  let foreignCategoryName: string;
  let ownCategoryIds: readonly string[];
  let ownUpdatedAt: string;
  let foreignUpdatedAt: string;
  let sweepOwnRows: () => Promise<void>;

  const readRows = (table: string, club: TestClub): Promise<readonly Row[]> =>
    readRowsAsService(service, table, { column: "club_id", value: club.id });

  async function readUpdatedAt(club: TestClub): Promise<string> {
    const evaluation = (await readRows("member_evaluations", club)).find(
      (row) => row.user_id === club.members.player.userId,
    );
    return String(evaluation?.updated_at);
  }

  beforeAll(async () => {
    foreignCategoryId = await findSeededId(service, "evaluation_categories", b);
    const foreignCategories = await readRows("evaluation_categories", b);
    foreignCategoryName = String(
      foreignCategories.find(({ id }) => id === foreignCategoryId)?.name,
    );
    ownCategoryIds = (await readRows("evaluation_categories", a)).map(
      ({ id }) => String(id),
    );
    ownUpdatedAt = await readUpdatedAt(a);
    foreignUpdatedAt = await readUpdatedAt(b);
    sweepOwnRows = await rememberSeededRows(service, a);
  });

  afterEach(() => sweepOwnRows());

  describe("listados", () => {
    itListsNothingForeign(run, [
      {
        name: "evaluations",
        pathOf: () => EVALUATIONS,
        reachableBy: EVALUATORS,
      },
      {
        name: "evaluations/[id]",
        pathOf: () => `${EVALUATIONS}/${a.members.player.userId}`,
        reachableBy: EVALUATORS,
      },
      {
        name: "evaluations/categories",
        pathOf: () => CATEGORIES,
        reachableBy: EVALUATORS,
      },
    ]);

    it("GET evaluations trae justo a los socios activos de A", async () => {
      const answer = await asCoachOfA({ method: "GET", path: EVALUATIONS });

      const { members } = dataOf<{ members: readonly { userId: string }[] }>(
        answer,
      );
      const { admin, coach, committee, player } = a.members;
      expect(members.map(({ userId }) => userId).sort()).toEqual(
        [admin, coach, committee, player].map(({ userId }) => userId).sort(),
      );
    });

    it("GET evaluations no mueve sus medias cuando cambian las notas de B", async () => {
      const request = { method: "GET", path: EVALUATIONS } as const;

      await expectUnmovedByForeignChange(service, b, {
        table: "member_evaluation_ratings",
        change: { rating: 1 },
        own: { client: clientOf(appUrl, a, "coach"), request },
        foreign: { client: clientOf(appUrl, b, "coach"), request },
      });
    });

    it("GET evaluations/categories trae justo las de A", async () => {
      const answer = await asCoachOfA({ method: "GET", path: CATEGORIES });

      const { categories } = dataOf<{ categories: readonly Category[] }>(
        answer,
      );
      expect(categories.map(({ id }) => id).sort()).toEqual(
        [...ownCategoryIds].sort(),
      );
    });
  });

  describe("identificador de otro club", () => {
    const memberRefusal = {
      status: 404,
      proof: "No existe ese miembro en tu club.",
    };
    const categoryRefusal = {
      status: 404,
      proof: "No existe esa categoría en tu club.",
    };

    itAnswersAsUnknown(run, [
      ...[
        { whose: "con evaluación", userId: b.members.player.userId },
        { whose: "sin evaluación", userId: b.members.coach.userId },
      ].flatMap(({ whose, userId }) => [
        {
          name: `GET evaluations/[id] de un socio ${whose}`,
          foreignId: () => userId,
          requestFor: (id: string) => ({
            method: "GET" as const,
            path: `${EVALUATIONS}/${id}`,
          }),
          reachableBy: EVALUATORS,
          refusal: memberRefusal,
        },
        {
          name: `POST evaluations/[id] de un socio ${whose}`,
          foreignId: () => userId,
          requestFor: (id: string) => ({
            method: "POST" as const,
            path: `${EVALUATIONS}/${id}`,
          }),
          reachableBy: EVALUATORS,
          refusal: memberRefusal,
        },
        {
          name: `POST evaluations/[id]/refresh de un socio ${whose}`,
          foreignId: () => userId,
          requestFor: (id: string) => ({
            method: "POST" as const,
            path: `${EVALUATIONS}/${id}/refresh`,
          }),
          reachableBy: EVALUATORS,
          refusal: memberRefusal,
        },
      ]),
      {
        // Con la fecha y la categoría de verdad: si faltara mirar el club del
        // jugador, la nota se guardaría.
        name: "PUT evaluations/[id]",
        foreignId: () => b.members.player.userId,
        requestFor: (id) => ({
          method: "PUT",
          path: `${EVALUATIONS}/${id}`,
          body: {
            expectedUpdatedAt: foreignUpdatedAt,
            ratings: [{ categoryId: foreignCategoryId, rating: 1 }],
          },
        }),
        reachableBy: EVALUATORS,
        refusal: memberRefusal,
      },
      ...[{ name: "Categoría robada" }, { isActive: false }].map((body) => ({
        name: `PATCH evaluations/categories/[id] con ${Object.keys(body)[0]}`,
        foreignId: () => foreignCategoryId,
        requestFor: (id: string) => ({
          method: "PATCH" as const,
          path: `${CATEGORIES}/${id}`,
          body,
        }),
        reachableBy: EVALUATORS,
        refusal: categoryRefusal,
      })),
    ]);
  });

  describe("identificador de otro club en el cuerpo", () => {
    itAnswersAsUnknown(run, [
      {
        name: "PUT evaluations/[id] de A con una categoría",
        foreignId: () => foreignCategoryId,
        requestFor: (categoryId) => ({
          method: "PUT",
          path: `${EVALUATIONS}/${a.members.player.userId}`,
          body: {
            expectedUpdatedAt: ownUpdatedAt,
            ratings: [{ categoryId, rating: 1 }],
          },
        }),
        reachableBy: EVALUATORS,
        refusal: { status: 400, proof: "unknown_category" },
      },
      {
        // Una de A cambiada por una de B: la cuenta sigue cuadrando.
        name: "PUT evaluations/categories/order con una categoría",
        foreignId: () => foreignCategoryId,
        requestFor: (categoryId) => ({
          method: "PUT",
          path: `${CATEGORIES}/order`,
          body: { categoryIds: [categoryId, ...ownCategoryIds.slice(1)] },
        }),
        reachableBy: EVALUATORS,
        refusal: { status: 409, proof: "Alguien cambió las categorías" },
      },
    ]);

    it("crear y poner al día una evaluación de A sólo usa las categorías de A, aunque el cuerpo nombre una de B", async () => {
      const evaluation = `${EVALUATIONS}/${a.members.coach.userId}`;
      const body = {
        clubId: b.id,
        ratings: [{ categoryId: foreignCategoryId, rating: 1 }],
      };

      const [created, refreshed, read] = await expectNothingWritten(
        service,
        [b],
        async () =>
          [
            await asCoachOfA({ method: "POST", path: evaluation, body }),
            await asCoachOfA({
              method: "POST",
              path: `${evaluation}/refresh`,
              body,
            }),
            await asCoachOfA({ method: "GET", path: evaluation }),
          ] as const,
      );

      expect([created.status, refreshed.status]).toEqual([201, 200]);
      for (const answer of [created, refreshed, read]) {
        expectNoTraceOf(b, answer, `${evaluation} como Coach`);
      }
      const { ratings, isCurrent } = dataOf<Evaluation>(read);
      expect(ratings.map(({ categoryId }) => categoryId).sort()).toEqual(
        [...ownCategoryIds].sort(),
      );
      // Con las categorías de B en la cuenta, siempre le faltaría alguna.
      expect(isCurrent).toBe(true);
    });

    it("una categoría de A puede llamarse como una de B: no se dice que ya existe", async () => {
      const create = (name: string) =>
        asCoachOfA({ method: "POST", path: CATEGORIES, body: { name } });

      const answers = await expectNothingWritten(service, [b], async () => {
        const created = await create("Categoría por renombrar");
        const { categories } = dataOf<{ categories: readonly Category[] }>(
          created,
        );
        const added = categories.find(({ id }) => !ownCategoryIds.includes(id));
        const renamed = await asCoachOfA({
          method: "PATCH",
          path: `${CATEGORIES}/${added?.id}`,
          body: { name: foreignCategoryName },
        });
        await sweepOwnRows();
        return [renamed, await create(foreignCategoryName)];
      });

      expect(answers.map(({ status }) => status)).toEqual([200, 201]);
    });

    it("POST evaluations/categories no acepta el club en el cuerpo", async () => {
      const answer = await expectNothingWritten(service, [a, b], () =>
        asCoachOfA({
          method: "POST",
          path: CATEGORIES,
          body: { name: "Categoría nueva", clubId: b.id },
        }),
      );

      expect(answer.status, answer.body).toBe(400);
    });
  });
});
