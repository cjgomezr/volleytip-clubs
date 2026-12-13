import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { load } from "js-yaml";
import { describe, expect, it } from "vitest";
import { ISOLATION_PROJECT_NAME } from "../../support/test-projects.mts";
import { RUN_INTEGRATION_TESTS_ENV } from "../../support/test-selection.mts";

/**
 * La suite de aislamiento entre clubes dentro de `checks` (#9). Va en un paso
 * propio, después del build: ataca la app arrancada, y los tests de captura
 * de UI del paso `Tests` necesitan libre el puerto en el que escucha.
 */

const REPO_ROOT = path.resolve(__dirname, "../../..");
const WORKFLOW_PATH = path.join(REPO_ROOT, ".github/workflows/checks.yml");
const START_STEP = "Arranca la aplicación";
const ISOLATION_STEP = "Tests de aislamiento entre clubes";
const NOT_TEXT_ONLY = "steps.texto.outputs.solo_texto != 'true'";

interface Step {
  name?: string;
  uses?: string;
  run?: string;
  if?: string;
  env?: Record<string, string>;
}

function checksSteps(): Step[] {
  const workflow = load(readFileSync(WORKFLOW_PATH, "utf8")) as {
    jobs: Record<string, { steps: Step[] }>;
  };
  const job = workflow.jobs.checks;
  if (!job) throw new Error("el workflow no tiene el job checks");
  return job.steps;
}

function indexOfStep(name: string): number {
  const index = checksSteps().findIndex((step) => step.name === name);
  if (index === -1) throw new Error(`el job checks no tiene el paso "${name}"`);
  return index;
}

function stepNamed(name: string): Step {
  return checksSteps()[indexOfStep(name)]!;
}

describe("la suite de aislamiento en checks", () => {
  it("arranca la app compilada y espera a que conteste", () => {
    const { run } = stepNamed(START_STEP);

    expect(run).toMatch(/npm run start/);
    expect(run).toMatch(/\/api\/v1\/health/);
    expect(run).toMatch(/exit 1/);
  });

  it("la arranca con el proveedor de correo de mentira", () => {
    const { run, env } = stepNamed(START_STEP);
    const preload = "./tests/support/fake-email-provider.cjs";

    expect(run).toContain(`NODE_OPTIONS="--require ${preload}"`);
    expect(existsSync(path.join(REPO_ROOT, preload))).toBe(true);
    expect(JSON.stringify({ run, env })).not.toMatch(/RESEND_API_KEY/);
  });

  it("la arranca después de compilarla y de levantar Supabase", () => {
    const supabaseIndex = checksSteps().findIndex(
      (step) => step.uses === "./.github/actions/supabase-local",
    );

    expect(supabaseIndex).toBeGreaterThanOrEqual(0);
    expect(indexOfStep(START_STEP)).toBeGreaterThan(supabaseIndex);
    expect(indexOfStep(START_STEP)).toBeGreaterThan(indexOfStep("Build"));
  });

  it("corre la suite con la app arrancada", () => {
    const { run, env } = stepNamed(ISOLATION_STEP);

    expect(run).toBe(`npm test -- --project ${ISOLATION_PROJECT_NAME}`);
    expect(env?.[RUN_INTEGRATION_TESTS_ENV]).toBe("1");
    expect(indexOfStep(ISOLATION_STEP)).toBeGreaterThan(
      indexOfStep(START_STEP),
    );
  });

  it("no la corre en el paso Tests, donde la app todavía no está", () => {
    expect(stepNamed("Tests").run).toBe(
      `npm test -- --project '!${ISOLATION_PROJECT_NAME}'`,
    );
  });

  it.each([START_STEP, ISOLATION_STEP])(
    "se salta el paso %s en un PR de sólo texto",
    (name) => {
      expect(stepNamed(name).if).toContain(NOT_TEXT_ONLY);
    },
  );

  it.each([START_STEP, ISOLATION_STEP])(
    "se salta el paso %s antes del bootstrap",
    (name) => {
      expect(stepNamed(name).if).toContain(
        "steps.repo.outputs.bootstrapped == 'true'",
      );
    },
  );

  it.each([START_STEP, ISOLATION_STEP])(
    "no da ningún secreto al paso %s",
    (name) => {
      expect(JSON.stringify(stepNamed(name))).not.toMatch(/secrets\./);
    },
  );
});
