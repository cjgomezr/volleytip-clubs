import { configDefaults } from "vitest/config";
import { NETWORK_TEST_TIMEOUT_MS } from "./network-test-timeout";
import {
  INTEGRATION_TEST_PATTERNS,
  ISOLATION_TEST_PATTERNS,
  selectExcludedTests,
} from "./test-selection.mts";

/**
 * Los proyectos de Vitest (#431).
 *
 * Los tests de red hablan con `volleytip-clubs-dev`. Lanzados en paralelo, como los
 * unitarios, CI llegó a más de 20.000 peticiones cada cinco minutos: la base
 * contestaba cada vez más despacio y los tests agotaban su plazo sin estar
 * rotos. Por eso corren de uno en uno en su propio proyecto, y los unitarios
 * siguen en paralelo.
 *
 * Los de aislamiento entre clubes (#9) también hablan con la base y tienen un
 * proyecto propio: su arranque siembra dos clubes y exige la app en marcha, y
 * correr un solo test de RLS no debería pagar ninguna de las dos cosas.
 */

export const UNIT_PROJECT_NAME = "unit";
export const INTEGRATION_PROJECT_NAME = "integration";
export const ISOLATION_PROJECT_NAME = "isolation";

/** Un solo worker: los archivos de red nunca se solapan. Vitest los manda a
 * su grupo secuencial, tras los unitarios, sólo con `isolate: true` (el valor
 * por defecto); con `isolate: false` se negaría a arrancar. */
const SEQUENTIAL_WORKERS = 1;

export const SHARED_SETUP_FILE = "./vitest.setup.ts";
/** Pone tiempo máximo a las peticiones a dev y reintenta las lecturas
 * colgadas (#506). Es sólo del arnés de red: los unitarios no hablan con dev,
 * y la aplicación no reintenta (#165). */
export const INTEGRATION_FETCH_TIMEOUT_SETUP_FILE =
  "./tests/support/integration-fetch-timeout.setup.ts";

export const TWO_CLUBS_GLOBAL_SETUP_FILE =
  "./tests/support/two-clubs-global-setup.ts";

// *.test.ts(x) is Vitest; *.spec.ts is Playwright. Keeping the split on the
// extension stops each runner from collecting the other one's suite.
const TEST_FILES = [
  "tests/unit/**/*.test.ts",
  "tests/unit/**/*.test.tsx",
  "tests/rls/**/*.test.ts",
] as const;

type Environment = Readonly<Record<string, string | undefined>>;

type ProjectFiles = {
  readonly include: readonly string[];
  readonly exclude: readonly string[];
  readonly setupFiles: readonly string[];
  readonly globalSetup?: string;
};

export type TestProjectSelection =
  | (ProjectFiles & {
      readonly name: typeof UNIT_PROJECT_NAME;
      readonly fileParallelism?: undefined;
      readonly maxWorkers?: undefined;
      readonly testTimeout?: undefined;
      readonly hookTimeout?: undefined;
    })
  | (ProjectFiles & {
      readonly name:
        typeof INTEGRATION_PROJECT_NAME | typeof ISOLATION_PROJECT_NAME;
      readonly fileParallelism: false;
      readonly maxWorkers: typeof SEQUENTIAL_WORKERS;
      readonly testTimeout: number;
      readonly hookTimeout: number;
    });

/** Lo común a los proyectos que hablan con la base. */
const NETWORK_PROJECT = {
  setupFiles: [SHARED_SETUP_FILE, INTEGRATION_FETCH_TIMEOUT_SETUP_FILE],
  fileParallelism: false,
  maxWorkers: SEQUENTIAL_WORKERS,
  // Un test o un hook que no fije su plazo no debe agotarse antes que una
  // lectura colgada con todos sus reintentos (#506).
  testTimeout: NETWORK_TEST_TIMEOUT_MS,
  hookTimeout: NETWORK_TEST_TIMEOUT_MS,
} as const;

export function selectTestProjects(
  env: Environment,
): readonly TestProjectSelection[] {
  return [
    {
      name: UNIT_PROJECT_NAME,
      include: TEST_FILES,
      exclude: [...configDefaults.exclude, ...INTEGRATION_TEST_PATTERNS],
      setupFiles: [SHARED_SETUP_FILE],
    },
    {
      ...NETWORK_PROJECT,
      name: INTEGRATION_PROJECT_NAME,
      include: INTEGRATION_TEST_PATTERNS,
      exclude: selectExcludedTests(env),
    },
    {
      ...NETWORK_PROJECT,
      name: ISOLATION_PROJECT_NAME,
      include: ISOLATION_TEST_PATTERNS,
      exclude: selectExcludedTests(env),
      globalSetup: TWO_CLUBS_GLOBAL_SETUP_FILE,
    },
  ];
}
