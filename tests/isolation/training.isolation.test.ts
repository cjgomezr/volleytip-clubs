// @vitest-environment node
import { beforeAll, describe, expect, it } from "vitest";
import { createServiceRoleClient } from "@/lib/supabase/service-client";
import {
  ask,
  clientOf,
  dataOf,
  findSeededId,
} from "../support/cross-club-attack";
import {
  itAnswersAsUnknown,
  itListsNothingForeign,
  readClubRows,
  TRAINING_TABLES,
} from "../support/cross-club-cases";
import { describeWithTwoClubs } from "../support/two-clubs-context";

/** El plan y las marcas de quien entrena, atacados por la API desde cada rol
 * de A contra lo de B (#15). Planificar está en
 * `training-manage.isolation.test.ts`. */

const TRAINING = "/api/v1/training";
const PLAN = `${TRAINING}/plan`;
const MY_MARKS = `${TRAINING}/marks/me`;

const MARK_NOT_FOUND = { status: 404, proof: "La marca no existe." };

describeWithTwoClubs("training", ({ clubs, appUrl }) => {
  const service = createServiceRoleClient(process.env);
  const run = { service, clubs, appUrl, tables: TRAINING_TABLES };
  const { a, b } = clubs;
  let foreignCycleId: string;
  let foreignMarkId: string;

  beforeAll(async () => {
    // El de todo el club: el de grupos lo negaría la audiencia aunque faltara
    // mirar el club.
    const wholeClubCycle = (
      await readClubRows(service, "training_cycles", b)
    ).find(({ audience }) => audience === "club");
    if (wholeClubCycle === undefined) {
      throw new Error(`${b.name} no tiene un ciclo para todo el club`);
    }
    foreignCycleId = String(wholeClubCycle.id);
    foreignMarkId = await findSeededId(service, "training_marks", b);
  });

  describe("listados", () => {
    itListsNothingForeign(run, [
      { name: "training/plan", pathOf: () => PLAN },
      { name: "training/plan de la semana 1", pathOf: () => `${PLAN}?week=1` },
      { name: "training/marks/me", pathOf: () => MY_MARKS },
    ]);

    it("GET training/plan enseña a la Player de A un ciclo de A", async () => {
      const answer = await ask(clientOf(appUrl, a, "player"), {
        method: "GET",
        path: PLAN,
      });

      const plan = dataOf<{ cycle: { name: string } | null }>(answer);
      expect(plan.cycle?.name).toContain(a.marker);
    });

    it("GET training/marks/me enseña a la Player de A sus marcas de A", async () => {
      const answer = await ask(clientOf(appUrl, a, "player"), {
        method: "GET",
        path: MY_MARKS,
      });

      const { marks } = dataOf<{ marks: readonly { name: string }[] }>(answer);
      expect(marks.length).toBeGreaterThan(0);
      expect(marks.every(({ name }) => name.includes(a.marker))).toBe(true);
    });
  });

  describe("identificador de otro club", () => {
    itAnswersAsUnknown(run, [
      {
        name: "GET training/plan?cycle=[id]",
        foreignId: () => foreignCycleId,
        requestFor: (id) => ({ method: "GET", path: `${PLAN}?cycle=${id}` }),
        refusal: { status: 404, proof: "que puedas ver" },
      },
      {
        name: "PUT training/marks/[id]/me",
        foreignId: () => foreignMarkId,
        requestFor: (id) => ({
          method: "PUT",
          path: `${TRAINING}/marks/${id}/me`,
          body: { value: 95 },
        }),
        refusal: MARK_NOT_FOUND,
      },
      {
        name: "DELETE training/marks/[id]/me",
        foreignId: () => foreignMarkId,
        requestFor: (id) => ({
          method: "DELETE",
          path: `${TRAINING}/marks/${id}/me`,
        }),
        refusal: MARK_NOT_FOUND,
      },
    ]);
  });
});
