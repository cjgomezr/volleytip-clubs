import type { TestProject } from "vitest/node";
import { assertTestSupabaseEnvironment } from "@/lib/supabase/environment-guard";
import { loadLocalEnvFile } from "./load-local-env";
import { decideSupabaseCredentials } from "./supabase-credentials";
import { createRunId } from "./test-member-pool";
import { countClubRows, deleteStaleTestClubs, seedTwoClubs } from "./two-clubs";
import { TWO_CLUBS_KEY } from "./two-clubs-context";
import { createTwoClubsDependencies } from "./two-clubs-dependencies";

const DEFAULT_APP_URL = "http://localhost:3417";
const HEALTH_PATH = "/api/v1/health";
const HEALTH_TIMEOUT_MS = 15_000;

/** Por qué no se puede atacar la app, o `null` si contesta. */
async function describeAppFailure(appUrl: string): Promise<string | null> {
  try {
    const response = await fetch(new URL(HEALTH_PATH, appUrl), {
      signal: AbortSignal.timeout(HEALTH_TIMEOUT_MS),
    });
    return response.ok
      ? null
      : `${appUrl}${HEALTH_PATH} contestó ${response.status}`;
  } catch {
    return `la app no contesta en ${appUrl}; arráncala y corre RUN_INTEGRATION_TESTS=1 npm test -- --project isolation`;
  }
}

/** Por qué se salta la suite, o `null` si puede correr. Misma asimetría que
 * `decideSupabaseCredentials`: en una máquina se salta, en CI rompe. */
async function findSkipReason(appUrl: string): Promise<string | null> {
  const credentials = decideSupabaseCredentials(process.env);
  if (credentials.kind === "skip") {
    return credentials.reason;
  }
  const appFailure = await describeAppFailure(appUrl);
  if (appFailure !== null && (process.env.CI ?? "") !== "") {
    throw new Error(`La suite de aislamiento no puede correr: ${appFailure}`);
  }
  return appFailure;
}

/** Borra los clubes al cerrar. Vitest imprime el error de un cierre pero sale
 * en verde, así que un resto sin borrar pone también el código de salida. */
export async function removeOrFailRun(
  remove: () => Promise<string | null>,
): Promise<void> {
  const failure = await remove();
  if (failure !== null) {
    process.exitCode = 1;
    throw new Error(`No se pudo borrar los clubes de prueba: ${failure}`);
  }
}

/** Siembra los dos clubes una vez por corrida y los borra al terminar, haya
 * tests en rojo o no. Corre antes que `vitest.setup.ts`, así que el guardia de
 * entornos se comprueba también aquí. */
export default async function prepareTwoClubs(
  project: TestProject,
): Promise<(() => Promise<void>) | undefined> {
  loadLocalEnvFile();
  assertTestSupabaseEnvironment();
  const appUrl = process.env.APP_URL ?? DEFAULT_APP_URL;

  const skipReason = await findSkipReason(appUrl);
  if (skipReason !== null) {
    console.warn(`⚠ Suite de aislamiento saltada: ${skipReason}`);
    project.provide(TWO_CLUBS_KEY, { kind: "skip", reason: skipReason });
    return undefined;
  }

  const deps = createTwoClubsDependencies(process.env, createRunId());
  await deleteStaleTestClubs(deps);
  if (deps.directoryEmailSends === null) {
    console.warn(
      "⚠ directory_email_sends se queda sin sembrar: en este Supabase no hay permiso para borrarla después.",
    );
  }
  const { clubs, remove } = await seedTwoClubs(deps);

  try {
    const [a, b] = await Promise.all([
      countClubRows(deps.client, clubs.a.id),
      countClubRows(deps.client, clubs.b.id),
    ]);
    project.provide(TWO_CLUBS_KEY, {
      kind: "ready",
      run: {
        clubs,
        appUrl,
        rowCounts: { a, b },
        unseededTables:
          deps.directoryEmailSends === null ? ["directory_email_sends"] : [],
      },
    });
  } catch (failure) {
    await removeOrFailRun(remove);
    throw failure;
  }
  return () => removeOrFailRun(remove);
}
