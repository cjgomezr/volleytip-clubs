// @vitest-environment node
import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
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
  createWriteWatcher,
  type ForeignIdAttack,
  itAnswersAsUnknown,
  itListsNothingForeign,
  readClubRows,
  rememberSeededRows,
} from "../support/cross-club-cases";
import { readRowsAsService } from "../support/direct-session";
import { describeSupabaseFailure } from "../support/supabase-retry";
import { listClubFiles, type TestClub } from "../support/two-clubs";
import { describeWithTwoClubs } from "../support/two-clubs-context";

/** Planificar el entrenamiento, atacado por la API desde cada rol de A contra
 * los ciclos, rutinas, marcas y ejercicios de B (#15). */

const MANAGE = "/api/v1/training/manage";
const CYCLES = `${MANAGE}/cycles`;
const EXERCISES = `${MANAGE}/exercises`;
const MARKS = `${MANAGE}/marks`;
const ROUTINES = `${MANAGE}/routines`;

/** Committee y Player reciben 403: sólo planifican el Admin y el Coach. */
const PLANNERS: readonly AttackerKey[] = ["admin", "coach"];

/** El entrenamiento de un club, además de lo que ya vigila cada ataque
 * (socios, grupos, bitácora y avisos). */
const TRAINING_TABLES = [
  "training_cycles",
  "training_cycle_groups",
  "training_cycle_weeks",
  "training_cycle_days",
  "training_routines",
  "training_routine_items",
  "training_marks",
  "training_member_marks",
  "training_exercises",
] as const;

/** Donde deja filas lo que A hace con lo suyo. Un ciclo se lleva en cascada
 * sus semanas, sus días y sus rutinas. */
const TRAINING_SWEPT_TABLES = ["training_cycles"] as const;

const CYCLE_NOT_FOUND = {
  status: 404,
  proof: "No existe ese ciclo en tu club.",
};
const ROUTINE_NOT_FOUND = {
  status: 404,
  proof: "No existe esa rutina en tu club.",
};
const MARK_NOT_FOUND = {
  status: 404,
  proof: "No existe esa marca en tu club.",
};
const EXERCISE_NOT_FOUND = {
  status: 404,
  proof: "No existe ese ejercicio en tu club.",
};
const LIBRARY_EXERCISE_REASON = "library_exercise";

const FORM_BOUNDARY = "aislamiento-entrenamiento";

/** Un formulario multipart sólo con textos, como el de un ejercicio. */
function exerciseForm(
  fields: Readonly<Record<string, string>>,
): Pick<ApiRequest, "body" | "headers"> {
  const parts = Object.entries(fields).map(
    ([name, value]) =>
      `--${FORM_BOUNDARY}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`,
  );
  return {
    body: new TextEncoder().encode(`${parts.join("")}--${FORM_BOUNDARY}--\r\n`),
    headers: {
      "content-type": `multipart/form-data; boundary=${FORM_BOUNDARY}`,
    },
  };
}

/** Una fila de ejercicio de una rutina, con su carga. */
function exerciseItem(
  exerciseId: string,
  load: Readonly<Record<string, unknown>> = { kind: "none" },
): Readonly<Record<string, unknown>> {
  return { kind: "exercise", exerciseId, sets: 3, reps: "5", load };
}

/** Lo que nace en esas tablas de A después de sembrar, para borrarlo. */
async function rememberSeededTraining(
  service: ReturnType<typeof createServiceRoleClient>,
  club: TestClub,
): Promise<() => Promise<void>> {
  const seeded = await Promise.all(
    TRAINING_SWEPT_TABLES.map(async (table) => ({
      table,
      ids: (await readClubRows(service, table, club)).map(({ id }) => id),
    })),
  );
  return async () => {
    const failures: (string | null)[] = [];
    for (const { table, ids } of seeded) {
      failures.push(
        await describeSupabaseFailure(`borrar lo nuevo de ${table}`, () =>
          service
            .from(table)
            .delete()
            .eq("club_id", club.id)
            .not("id", "in", `(${ids.join(",")})`),
        ),
      );
    }
    expect(failures.filter((failure) => failure !== null)).toEqual([]);
  };
}

describeWithTwoClubs("training/manage", ({ clubs, appUrl, rowCounts }) => {
  const service = createServiceRoleClient(process.env);
  const run = { service, clubs, appUrl, tables: TRAINING_TABLES };
  const { a, b } = clubs;
  const expectUntouched = createWriteWatcher(TRAINING_TABLES);
  const askAs = (club: TestClub, key: AttackerKey, request: ApiRequest) =>
    ask(clientOf(appUrl, club, key), request);
  const libraryName = `Biblioteca aislamiento ${randomUUID()}`;
  let ownCycleId: string;
  let ownRoutineId: string;
  let ownExerciseId: string;
  let ownMarkId: string;
  let ownGroupId: string;
  let foreignCycleId: string;
  let foreignRoutineId: string;
  let foreignExerciseId: string;
  let foreignMarkId: string;
  let foreignGroupId: string;
  let libraryExerciseId: string;
  let sweepOwnRows: () => Promise<void>;
  let sweepOwnTraining: () => Promise<void>;

  beforeAll(async () => {
    ownCycleId = await findSeededId(service, "training_cycles", a);
    ownRoutineId = await findSeededId(service, "training_routines", a);
    ownExerciseId = await findSeededId(service, "training_exercises", a);
    ownMarkId = await findSeededId(service, "training_marks", a);
    ownGroupId = await findSeededId(service, "groups", a);
    foreignCycleId = await findSeededId(service, "training_cycles", b);
    foreignRoutineId = await findSeededId(service, "training_routines", b);
    foreignExerciseId = await findSeededId(service, "training_exercises", b);
    foreignMarkId = await findSeededId(service, "training_marks", b);
    foreignGroupId = await findSeededId(service, "groups", b);
    // La biblioteca no es de ningún club: la siembra no la trae.
    const { data, error } = await service
      .from("training_exercises")
      .insert({ source: "library", name: libraryName })
      .select("id")
      .single();
    expect(error).toBeNull();
    libraryExerciseId = String(data?.id);
    sweepOwnRows = await rememberSeededRows(service, a);
    sweepOwnTraining = await rememberSeededTraining(service, a);
  });

  afterEach(async () => {
    await sweepOwnTraining();
    await sweepOwnRows();
  });

  afterAll(async () => {
    const failure = await describeSupabaseFailure(
      "borrar el ejercicio de la biblioteca",
      () =>
        service.from("training_exercises").delete().eq("id", libraryExerciseId),
    );
    expect(failure).toBeNull();
  });

  describe("listados", () => {
    itListsNothingForeign(run, [
      {
        name: "training/manage/cycles",
        pathOf: () => CYCLES,
        reachableBy: PLANNERS,
      },
      {
        name: "training/manage/cycles/[id] de A",
        pathOf: () => `${CYCLES}/${ownCycleId}`,
        reachableBy: PLANNERS,
      },
      {
        name: "training/manage/exercises",
        pathOf: () => EXERCISES,
        reachableBy: PLANNERS,
      },
      {
        name: "training/manage/exercises de la biblioteca",
        pathOf: () => `${EXERCISES}?source=library`,
        reachableBy: PLANNERS,
      },
      {
        name: "training/manage/exercises del club",
        pathOf: () => `${EXERCISES}?source=club`,
        reachableBy: PLANNERS,
      },
      {
        name: "training/manage/exercises/[id]/last-dose de A",
        pathOf: () => `${EXERCISES}/${ownExerciseId}/last-dose`,
        reachableBy: PLANNERS,
      },
      {
        name: "training/manage/marks",
        pathOf: () => MARKS,
        reachableBy: PLANNERS,
      },
      {
        name: "training/manage/routines compartidas",
        pathOf: () => `${ROUTINES}?scope=shared`,
        reachableBy: PLANNERS,
      },
      {
        name: "training/manage/routines de un ciclo de A",
        pathOf: () => `${ROUTINES}?cycle=${ownCycleId}`,
        reachableBy: PLANNERS,
      },
      {
        name: "training/manage/routines/[id]/items de A",
        pathOf: () => `${ROUTINES}/${ownRoutineId}/items`,
        reachableBy: PLANNERS,
      },
    ]);

    it("GET training/manage/cycles trae los ciclos de A y ninguno más", async () => {
      const answer = await askAs(a, "coach", { method: "GET", path: CYCLES });

      const { cycles } = dataOf<{ cycles: readonly { name: string }[] }>(
        answer,
      );
      expect(cycles).toHaveLength(rowCounts.a.training_cycles ?? 0);
      expect(cycles.every(({ name }) => name.includes(a.marker))).toBe(true);
    });

    it("GET training/manage/marks trae las marcas de A y ninguna más", async () => {
      const answer = await askAs(a, "coach", { method: "GET", path: MARKS });

      const { marks } = dataOf<{ marks: readonly { name: string }[] }>(answer);
      expect(marks).toHaveLength(rowCounts.a.training_marks ?? 0);
      expect(marks.every(({ name }) => name.includes(a.marker))).toBe(true);
    });

    it("GET training/manage/exercises del club trae los ejercicios de A y ninguno más", async () => {
      const answer = await askAs(a, "coach", {
        method: "GET",
        path: `${EXERCISES}?source=club`,
      });

      const { exercises } = dataOf<{
        exercises: readonly { name: string }[];
      }>(answer);
      expect(exercises).toHaveLength(rowCounts.a.training_exercises ?? 0);
      expect(exercises.every(({ name }) => name.includes(a.marker))).toBe(true);
    });
  });

  describe("identificador de otro club", () => {
    const cycleAttacks: readonly {
      readonly name: string;
      readonly requestFor: (id: string) => ApiRequest;
    }[] = [
      {
        name: "GET training/manage/cycles/[id]",
        requestFor: (id) => ({ method: "GET", path: `${CYCLES}/${id}` }),
      },
      {
        name: "PATCH training/manage/cycles/[id]",
        requestFor: (id) => ({
          method: "PATCH",
          path: `${CYCLES}/${id}`,
          body: { name: "Ciclo robado" },
        }),
      },
      {
        name: "PATCH training/manage/cycles/[id] con su audiencia",
        requestFor: (id) => ({
          method: "PATCH",
          path: `${CYCLES}/${id}?confirm=true`,
          body: { audience: { kind: "club" } },
        }),
      },
      {
        name: "DELETE training/manage/cycles/[id]",
        requestFor: (id) => ({ method: "DELETE", path: `${CYCLES}/${id}` }),
      },
      {
        name: "POST training/manage/cycles/[id]/activate",
        requestFor: (id) => ({
          method: "POST",
          path: `${CYCLES}/${id}/activate?confirm=true`,
        }),
      },
      {
        name: "POST training/manage/cycles/[id]/archive",
        requestFor: (id) => ({
          method: "POST",
          path: `${CYCLES}/${id}/archive`,
        }),
      },
      {
        name: "POST training/manage/cycles/[id]/copy-week-one",
        requestFor: (id) => ({
          method: "POST",
          path: `${CYCLES}/${id}/copy-week-one`,
        }),
      },
      {
        name: "PUT training/manage/cycles/[id]/days",
        requestFor: (id) => ({
          method: "PUT",
          path: `${CYCLES}/${id}/days`,
          body: { weekNo: 1, weekday: 1, slot: 1, routineId: null },
        }),
      },
      {
        name: "POST training/manage/cycles/[id]/duplicate",
        requestFor: (id) => ({
          method: "POST",
          path: `${CYCLES}/${id}/duplicate`,
        }),
      },
      {
        name: "PUT training/manage/cycles/[id]/weeks",
        requestFor: (id) => ({
          method: "PUT",
          path: `${CYCLES}/${id}/weeks`,
          body: { weekNo: 1, note: "Semana robada", dose: null },
        }),
      },
      {
        name: "POST training/manage/cycles/[id]/weeks/1/clear",
        requestFor: (id) => ({
          method: "POST",
          path: `${CYCLES}/${id}/weeks/1/clear`,
        }),
      },
      {
        name: "GET training/manage/routines?cycle=[id]",
        requestFor: (id) => ({
          method: "GET",
          path: `${ROUTINES}?cycle=${id}`,
        }),
      },
    ];

    itAnswersAsUnknown(
      run,
      cycleAttacks.map(({ name, requestFor }): ForeignIdAttack => ({
        name,
        foreignId: () => foreignCycleId,
        requestFor,
        reachableBy: PLANNERS,
        refusal: CYCLE_NOT_FOUND,
      })),
    );

    itAnswersAsUnknown(run, [
      {
        name: "PATCH training/manage/routines/[id]",
        foreignId: () => foreignRoutineId,
        requestFor: (id) => ({
          method: "PATCH",
          path: `${ROUTINES}/${id}`,
          body: { name: "Rutina robada" },
        }),
        reachableBy: PLANNERS,
        refusal: ROUTINE_NOT_FOUND,
      },
      {
        name: "DELETE training/manage/routines/[id]",
        foreignId: () => foreignRoutineId,
        requestFor: (id) => ({
          method: "DELETE",
          path: `${ROUTINES}/${id}?confirm=true`,
        }),
        reachableBy: PLANNERS,
        refusal: ROUTINE_NOT_FOUND,
      },
      {
        name: "GET training/manage/routines/[id]/items",
        foreignId: () => foreignRoutineId,
        requestFor: (id) => ({
          method: "GET",
          path: `${ROUTINES}/${id}/items`,
        }),
        reachableBy: PLANNERS,
        refusal: ROUTINE_NOT_FOUND,
      },
      {
        name: "PUT training/manage/routines/[id]/items",
        foreignId: () => foreignRoutineId,
        requestFor: (id) => ({
          method: "PUT",
          path: `${ROUTINES}/${id}/items`,
          body: { items: [] },
        }),
        reachableBy: PLANNERS,
        refusal: ROUTINE_NOT_FOUND,
      },
      {
        name: "PATCH training/manage/marks/[id]",
        foreignId: () => foreignMarkId,
        requestFor: (id) => ({
          method: "PATCH",
          path: `${MARKS}/${id}`,
          body: { name: "Marca robada" },
        }),
        reachableBy: PLANNERS,
        refusal: MARK_NOT_FOUND,
      },
      {
        name: "DELETE training/manage/marks/[id]",
        foreignId: () => foreignMarkId,
        requestFor: (id) => ({
          method: "DELETE",
          path: `${MARKS}/${id}?confirm=true`,
        }),
        reachableBy: PLANNERS,
        refusal: MARK_NOT_FOUND,
      },
      {
        name: "PATCH training/manage/exercises/[id]",
        foreignId: () => foreignExerciseId,
        requestFor: (id) => ({
          method: "PATCH",
          path: `${EXERCISES}/${id}`,
          ...exerciseForm({ name: "Ejercicio robado" }),
        }),
        reachableBy: PLANNERS,
        refusal: EXERCISE_NOT_FOUND,
      },
      {
        name: "DELETE training/manage/exercises/[id]",
        foreignId: () => foreignExerciseId,
        requestFor: (id) => ({ method: "DELETE", path: `${EXERCISES}/${id}` }),
        reachableBy: PLANNERS,
        refusal: EXERCISE_NOT_FOUND,
      },
      {
        name: "GET training/manage/exercises/[id]/last-dose",
        foreignId: () => foreignExerciseId,
        requestFor: (id) => ({
          method: "GET",
          path: `${EXERCISES}/${id}/last-dose`,
        }),
        reachableBy: PLANNERS,
        refusal: EXERCISE_NOT_FOUND,
      },
    ]);

    it.each(PLANNERS)(
      "las filas de B siguen en B tras los ataques del %s de A",
      async (key) => {
        const before = await Promise.all(
          TRAINING_TABLES.map((table) => readClubRows(service, table, b)),
        );
        const filesBefore = await listClubFiles(service, b.id);

        await askAs(a, key, {
          method: "DELETE",
          path: `${CYCLES}/${foreignCycleId}`,
        });
        await askAs(a, key, {
          method: "DELETE",
          path: `${EXERCISES}/${foreignExerciseId}`,
        });

        const after = await Promise.all(
          TRAINING_TABLES.map((table) => readClubRows(service, table, b)),
        );
        expect(after).toEqual(before);
        expect(await listClubFiles(service, b.id)).toEqual(filesBefore);
      },
    );
  });

  describe("identificador de otro club en el cuerpo", () => {
    const foreignGroupAudience = (id: string) => ({
      kind: "groups",
      groupIds: [ownGroupId, id],
    });
    const audienceRefusal = { status: 422, proof: "group_not_in_club" };

    itAnswersAsUnknown(run, [
      {
        // Junto a uno de A: uno propio no puede colar el ajeno.
        name: "POST training/manage/cycles con un grupo",
        foreignId: () => foreignGroupId,
        requestFor: (id) => ({
          method: "POST",
          path: CYCLES,
          body: {
            name: "Ciclo nuevo",
            weeks: 4,
            schedule: { kind: "start", startDate: "2027-03-01" },
            audience: foreignGroupAudience(id),
          },
        }),
        reachableBy: PLANNERS,
        refusal: audienceRefusal,
      },
      {
        name: "PATCH training/manage/cycles/[id] de A con un grupo",
        foreignId: () => foreignGroupId,
        requestFor: (id) => ({
          method: "PATCH",
          path: `${CYCLES}/${ownCycleId}?confirm=true`,
          body: { audience: foreignGroupAudience(id) },
        }),
        reachableBy: PLANNERS,
        refusal: audienceRefusal,
      },
      {
        name: "POST training/manage/routines con un ciclo",
        foreignId: () => foreignCycleId,
        requestFor: (id) => ({
          method: "POST",
          path: ROUTINES,
          body: { name: "Rutina nueva", cycleId: id },
        }),
        reachableBy: PLANNERS,
        refusal: CYCLE_NOT_FOUND,
      },
      {
        name: "PUT training/manage/cycles/[id]/days de A con una rutina",
        foreignId: () => foreignRoutineId,
        requestFor: (id) => ({
          method: "PUT",
          path: `${CYCLES}/${ownCycleId}/days`,
          body: { weekNo: 1, weekday: 2, slot: 1, routineId: id },
        }),
        reachableBy: PLANNERS,
        refusal: { status: 400, proof: "routine_not_allowed" },
      },
      {
        name: "PUT training/manage/routines/[id]/items de A con un ejercicio",
        foreignId: () => foreignExerciseId,
        requestFor: (id) => ({
          method: "PUT",
          path: `${ROUTINES}/${ownRoutineId}/items`,
          body: { items: [exerciseItem(ownExerciseId), exerciseItem(id)] },
        }),
        reachableBy: PLANNERS,
        refusal: { status: 400, proof: "unknown_reference" },
      },
      {
        name: "PUT training/manage/routines/[id]/items de A con una marca",
        foreignId: () => foreignMarkId,
        requestFor: (id) => ({
          method: "PUT",
          path: `${ROUTINES}/${ownRoutineId}/items`,
          body: {
            items: [
              exerciseItem(ownExerciseId, { kind: "week", markId: ownMarkId }),
              exerciseItem(ownExerciseId, { kind: "pct", markId: id, pct: 80 }),
            ],
          },
        }),
        reachableBy: PLANNERS,
        refusal: { status: 400, proof: "unknown_reference" },
      },
    ]);

    it("POST training/manage/routines con el club de B en el cuerpo se rechaza", async () => {
      const answer = await expectUntouched(service, [a, b], () =>
        askAs(a, "coach", {
          method: "POST",
          path: ROUTINES,
          body: { name: "Rutina nueva", clubId: b.id },
        }),
      );

      expect(answer.status, answer.body).toBe(400);
    });
  });

  describe("la biblioteca general", () => {
    const owners = [
      { club: "A", clubOf: () => a },
      { club: "B", clubOf: () => b },
    ];

    it.each(owners)(
      "el Coach de $club ve el ejercicio de la biblioteca",
      async ({ clubOf }) => {
        const answer = await askAs(clubOf(), "coach", {
          method: "GET",
          path: `${EXERCISES}?source=library&q=${encodeURIComponent(libraryName)}`,
        });

        const { exercises } = dataOf<{
          exercises: readonly { id: string }[];
        }>(answer);
        expect(exercises.map(({ id }) => id)).toEqual([libraryExerciseId]);
      },
    );

    const changes = owners.flatMap((owner) =>
      [
        {
          change: "edita",
          requestFor: (id: string): ApiRequest => ({
            method: "PATCH",
            path: `${EXERCISES}/${id}`,
            ...exerciseForm({ name: "Ejercicio cambiado" }),
          }),
        },
        {
          change: "borra",
          requestFor: (id: string): ApiRequest => ({
            method: "DELETE",
            path: `${EXERCISES}/${id}`,
          }),
        },
      ].map((attempt) => ({ ...owner, ...attempt })),
    );

    it.each(changes)(
      "el Coach de $club no $change el ejercicio de la biblioteca",
      async ({ clubOf, requestFor }) => {
        const before = await readRowsAsService(service, "training_exercises", {
          column: "id",
          value: libraryExerciseId,
        });

        const answer = await expectUntouched(service, [a, b], () =>
          askAs(clubOf(), "coach", requestFor(libraryExerciseId)),
        );

        expect(answer.status, answer.body).toBe(403);
        expect(answer.body).toContain(LIBRARY_EXERCISE_REASON);
        expect(
          await readRowsAsService(service, "training_exercises", {
            column: "id",
            value: libraryExerciseId,
          }),
        ).toEqual(before);
      },
    );
  });

  describe("lo que A hace con lo suyo", () => {
    const watchForeign = createWriteWatcher(TRAINING_TABLES);

    it("un ciclo duplicado, de copiarlo a borrarlo, no enseña ni toca nada de B", async () => {
      await watchForeign(service, [b], async () => {
        const duplicated = await askAs(a, "coach", {
          method: "POST",
          path: `${CYCLES}/${ownCycleId}/duplicate`,
        });
        expect(duplicated.status, duplicated.body).toBeLessThan(300);
        expectNoTraceOf(b, duplicated, "duplicar un ciclo de A");
        const { duplicatedCycleId } = dataOf<{ duplicatedCycleId: string }>(
          duplicated,
        );
        const path = `${CYCLES}/${duplicatedCycleId}`;

        const steps: readonly ApiRequest[] = [
          { method: "POST", path: `${path}/copy-week-one` },
          {
            method: "PUT",
            path: `${path}/weeks`,
            body: { weekNo: 2, note: "Semana dos", dose: null },
          },
          { method: "POST", path: `${path}/weeks/2/clear` },
          { method: "DELETE", path },
        ];
        for (const request of steps) {
          const step = `${request.method} ${request.path} como coach`;
          const answer = await askAs(a, "coach", request);
          expect(answer.status, `${step}: ${answer.body}`).toBeLessThan(300);
          expectNoTraceOf(b, answer, step);
        }
      });
    });

    /** Sin `?confirm`, activar un duplicado choca con su original, que sigue
     * activo, y no cambia nada: los choques que enseña tienen que ser de A. */
    it("POST training/manage/cycles/[id]/activate de A sólo choca con ciclos de A", async () => {
      const duplicated = await askAs(a, "coach", {
        method: "POST",
        path: `${CYCLES}/${ownCycleId}/duplicate`,
      });
      const { duplicatedCycleId } = dataOf<{ duplicatedCycleId: string }>(
        duplicated,
      );

      const answer = await watchForeign(service, [b], () =>
        askAs(a, "coach", {
          method: "POST",
          path: `${CYCLES}/${duplicatedCycleId}/activate`,
        }),
      );

      expect(answer.status, answer.body).toBe(409);
      expect(answer.body).toContain("cycle_conflicts");
      expect(answer.body).toContain(ownCycleId);
      expectNoTraceOf(b, answer, "activar un ciclo de A");
    });
  });
});
