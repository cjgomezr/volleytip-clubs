import {
  chmod,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import { spawn } from "node:child_process";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

const REPO_ROOT = path.resolve(__dirname, "../../..");
const SCRIPT = path.join(REPO_ROOT, "scripts/repo-settings.sh");

/** Lanza bash de verdad, así que compite por CPU con el resto de la suite.
 * Mismo motivo y mismo número que `process-backlog.test.ts` (issue #50). */
const REAL_PROCESS_TEST_TIMEOUT_MS = 20_000;

const REMOVE_TEMP_DIR_OPTIONS = {
  recursive: true,
  force: true,
  maxRetries: 5,
  retryDelay: 200,
} as const;

const REPO = "acme/repo";
const RULESET_NAME = "main protegido";
const EXISTING_RULESET_ID = 4242;
/** La app de GitHub Actions: el check `checks` sólo cuenta si lo informa ella. */
const GITHUB_ACTIONS_APP_ID = 15368;
const REPOSITORY_ADMIN_ROLE_ID = 5;

interface RunResult {
  code: number | null;
  stdout: string;
  stderr: string;
}

interface GhCall {
  method: string;
  path: string;
  body: unknown;
}

interface FakeGhState {
  repoJson?: string;
  rulesetsJson?: string;
  rulesetDetailJson?: string;
  isUnauthenticated?: boolean;
  /** "MÉTODO ruta" de la llamada que responde 403. */
  forbiddenCall?: string;
}

function toBashPath(nativePath: string): string {
  return nativePath.replace(/\\/g, "/");
}

function runScript(cwd: string, env: NodeJS.ProcessEnv): Promise<RunResult> {
  return new Promise((resolve, reject) => {
    const child = spawn("bash", [toBashPath(SCRIPT)], {
      cwd,
      env,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk: Buffer) => {
      stdout += chunk.toString();
    });
    child.stderr.on("data", (chunk: Buffer) => {
      stderr += chunk.toString();
    });
    child.on("error", reject);
    child.on("close", (code) => resolve({ code, stdout, stderr }));
  });
}

/** `gh` de mentira: responde según variables de entorno, anota cada llamada a
 * `gh api` (método, ruta y cuerpo) en GH_LOG y nunca toca GitHub. */
async function installFakeGh(cwd: string): Promise<string> {
  const binDir = path.join(cwd, "stub-bin");
  await mkdir(binDir, { recursive: true });
  const ghPath = path.join(binDir, "gh");
  const script = `#!/usr/bin/env bash
if [ "$1" = "auth" ] && [ "$2" = "status" ]; then
  if [ -n "\${FAKE_UNAUTHENTICATED:-}" ]; then
    echo "You are not logged into any GitHub hosts. To log in, run: gh auth login" >&2
    exit 1
  fi
  exit 0
fi

[ "$1" = "api" ] || { echo "fake gh: comando inesperado: $*" >&2; exit 64; }
shift
method=GET
route=""
input=""
while [ $# -gt 0 ]; do
  case "$1" in
    -X|--method) method="$2"; shift 2 ;;
    --input) input="$2"; shift 2 ;;
    -H|--header) shift 2 ;;
    -*) shift ;;
    *) route="$1"; shift ;;
  esac
done
route="\${route%%\\?*}"

body="null"
if [ "$input" = "-" ]; then
  body=$(cat)
fi
printf '%s\\t%s\\t%s\\n' "$method" "$route" "$(printf '%s' "$body" | tr -d '\\n')" >> "$GH_LOG"

if [ "$method $route" = "\${FAKE_FORBIDDEN_CALL:-}" ]; then
  echo '{"message":"Resource not accessible by personal access token","documentation_url":"https://docs.github.com/rest","status":"403"}'
  echo "gh: Resource not accessible by personal access token (HTTP 403)" >&2
  exit 1
fi

case "$method $route" in
  "GET repos/${REPO}") printf '%s' "$FAKE_REPO_JSON" ;;
  "GET repos/${REPO}/rulesets") printf '%s' "$FAKE_RULESETS_JSON" ;;
  "GET repos/${REPO}/rulesets/"*) printf '%s' "$FAKE_RULESET_DETAIL_JSON" ;;
  "POST repos/${REPO}/rulesets") echo '{"id":9999}' ;;
  *) echo '{}' ;;
esac
exit 0
`;
  await writeFile(ghPath, script, { mode: 0o755 });
  await chmod(ghPath, 0o755);
  return binDir;
}

function repoJson(
  overrides: {
    isAdmin?: boolean;
    allowAutoMerge?: boolean;
    deleteBranchOnMerge?: boolean;
    pushProtection?: "enabled" | "disabled";
  } = {},
): string {
  const pushProtection = overrides.pushProtection ?? "disabled";
  return JSON.stringify({
    full_name: REPO,
    allow_auto_merge: overrides.allowAutoMerge ?? false,
    delete_branch_on_merge: overrides.deleteBranchOnMerge ?? false,
    permissions: { admin: overrides.isAdmin ?? true, push: true, pull: true },
    security_and_analysis: {
      secret_scanning: { status: "enabled" },
      secret_scanning_push_protection: { status: pushProtection },
    },
  });
}

const CONFIGURED_REPO_JSON = repoJson({
  allowAutoMerge: true,
  deleteBranchOnMerge: true,
  pushProtection: "enabled",
});

function rulesetSummary(name: string): string {
  return JSON.stringify([
    {
      id: EXISTING_RULESET_ID,
      name,
      target: "branch",
      source_type: "Repository",
      source: REPO,
      enforcement: "active",
    },
  ]);
}

/** El detalle tal como lo devuelve GitHub: con los campos que el script no
 * pide (id, enlaces, fechas, valores por omisión) y en otro orden. */
function rulesetDetail(
  overrides: {
    requiredCheck?: string;
    bypassRoleId?: number;
    omitsOptionalDefaults?: boolean;
  } = {},
): string {
  const optionalDefaults = overrides.omitsOptionalDefaults
    ? {}
    : { do_not_enforce_on_create: false };
  return JSON.stringify({
    id: EXISTING_RULESET_ID,
    name: RULESET_NAME,
    target: "branch",
    source_type: "Repository",
    source: REPO,
    enforcement: "active",
    node_id: "RRS_abc",
    created_at: "2026-12-08T10:00:00.000Z",
    updated_at: "2026-12-08T10:00:00.000Z",
    current_user_can_bypass: "always",
    _links: { self: { href: "https://api.github.com/x" } },
    conditions: { ref_name: { exclude: [], include: ["~DEFAULT_BRANCH"] } },
    bypass_actors: [
      {
        actor_id: overrides.bypassRoleId ?? REPOSITORY_ADMIN_ROLE_ID,
        actor_type: "RepositoryRole",
        bypass_mode: "always",
      },
    ],
    rules: [
      {
        type: "required_status_checks",
        parameters: {
          ...optionalDefaults,
          required_status_checks: [
            {
              context: overrides.requiredCheck ?? "checks",
              integration_id: GITHUB_ACTIONS_APP_ID,
            },
          ],
          strict_required_status_checks_policy: false,
        },
      },
      { type: "non_fast_forward" },
      { type: "deletion" },
    ],
  });
}

function parseCalls(log: string): GhCall[] {
  return log
    .split("\n")
    .filter((line) => line.length > 0)
    .map((line) => {
      const [method = "", route = "", body = "null"] = line.split("\t");
      return { method, path: route, body: JSON.parse(body) as unknown };
    });
}

function isWrite(call: GhCall): boolean {
  return call.method !== "GET";
}

interface RulesetBody {
  name: string;
  enforcement: string;
  conditions: { ref_name: { include: string[] } };
  bypass_actors: {
    actor_id: number;
    actor_type: string;
    bypass_mode: string;
  }[];
  rules: {
    type: string;
    parameters?: {
      required_status_checks: { context: string; integration_id: number }[];
    };
  }[];
}

describe("scripts/repo-settings.sh", () => {
  let workDir: string;

  afterEach(async () => {
    if (workDir) await rm(workDir, REMOVE_TEMP_DIR_OPTIONS);
  });

  async function run(
    state: FakeGhState,
  ): Promise<RunResult & { calls: GhCall[] }> {
    workDir = await mkdtemp(path.join(tmpdir(), "repo-settings-"));
    const binDir = await installFakeGh(workDir);
    const logPath = path.join(workDir, "gh.log");
    await writeFile(logPath, "");
    const result = await runScript(workDir, {
      ...process.env,
      PATH: `${binDir}${path.delimiter}${process.env.PATH ?? ""}`,
      GITHUB_REPOSITORY: REPO,
      GH_LOG: toBashPath(logPath),
      FAKE_REPO_JSON: state.repoJson ?? repoJson(),
      FAKE_RULESETS_JSON: state.rulesetsJson ?? "[]",
      FAKE_RULESET_DETAIL_JSON: state.rulesetDetailJson ?? "{}",
      FAKE_UNAUTHENTICATED: state.isUnauthenticated ? "1" : "",
      FAKE_FORBIDDEN_CALL: state.forbiddenCall ?? "",
    });
    const calls = parseCalls(await readFile(logPath, "utf8"));
    return { ...result, calls };
  }

  describe("repo-settings.sh · repositorio sin regla", () => {
    async function createdRuleset(): Promise<RulesetBody> {
      const { code, calls } = await run({ rulesetsJson: "[]" });
      expect(code).toBe(0);
      const creations = calls.filter(
        (call) =>
          call.method === "POST" && call.path === `repos/${REPO}/rulesets`,
      );
      expect(creations).toHaveLength(1);
      return creations[0]?.body as RulesetBody;
    }

    it(
      "crea un ruleset activo sobre la rama por defecto que exige el check checks de GitHub Actions",
      async () => {
        const ruleset = await createdRuleset();

        expect(ruleset.name).toBe(RULESET_NAME);
        expect(ruleset.enforcement).toBe("active");
        expect(ruleset.conditions.ref_name.include).toEqual([
          "~DEFAULT_BRANCH",
        ]);
        const statusRule = ruleset.rules.find(
          (rule) => rule.type === "required_status_checks",
        );
        expect(statusRule?.parameters?.required_status_checks).toEqual([
          { context: "checks", integration_id: GITHUB_ACTIONS_APP_ID },
        ]);
      },
      REAL_PROCESS_TEST_TIMEOUT_MS,
    );

    it(
      "impide el force-push y el borrado de la rama",
      async () => {
        const ruleset = await createdRuleset();

        const ruleTypes = ruleset.rules.map((rule) => rule.type);
        expect(ruleTypes).toContain("non_fast_forward");
        expect(ruleTypes).toContain("deletion");
      },
      REAL_PROCESS_TEST_TIMEOUT_MS,
    );

    it(
      "sólo deja saltárselo al rol de administrador del repositorio",
      async () => {
        const ruleset = await createdRuleset();

        expect(ruleset.bypass_actors).toEqual([
          {
            actor_id: REPOSITORY_ADMIN_ROLE_ID,
            actor_type: "RepositoryRole",
            bypass_mode: "always",
          },
        ]);
      },
      REAL_PROCESS_TEST_TIMEOUT_MS,
    );
  });

  describe("repo-settings.sh · ajustes del repositorio", () => {
    it(
      "pide auto-merge, borrado de rama al fusionar y protección de push",
      async () => {
        const { code, calls } = await run({ repoJson: repoJson() });

        expect(code).toBe(0);
        const patches = calls.filter(
          (call) => call.method === "PATCH" && call.path === `repos/${REPO}`,
        );
        expect(patches).toHaveLength(1);
        expect(patches[0]?.body).toMatchObject({
          allow_auto_merge: true,
          delete_branch_on_merge: true,
          security_and_analysis: {
            secret_scanning_push_protection: { status: "enabled" },
          },
        });
      },
      REAL_PROCESS_TEST_TIMEOUT_MS,
    );
  });

  describe("repo-settings.sh · segunda corrida", () => {
    it(
      "con el ruleset y los ajustes ya iguales no escribe nada y sale con 0",
      async () => {
        const { code, calls, stdout } = await run({
          repoJson: CONFIGURED_REPO_JSON,
          rulesetsJson: rulesetSummary(RULESET_NAME),
          rulesetDetailJson: rulesetDetail(),
        });

        expect(code).toBe(0);
        expect(calls.filter(isWrite)).toEqual([]);
        expect(stdout).toContain("sin cambios");
      },
      REAL_PROCESS_TEST_TIMEOUT_MS,
    );

    it(
      "no confunde un parámetro opcional que GitHub omite con una diferencia",
      async () => {
        const { code, calls } = await run({
          repoJson: CONFIGURED_REPO_JSON,
          rulesetsJson: rulesetSummary(RULESET_NAME),
          rulesetDetailJson: rulesetDetail({ omitsOptionalDefaults: true }),
        });

        expect(code).toBe(0);
        expect(calls.filter(isWrite)).toEqual([]);
      },
      REAL_PROCESS_TEST_TIMEOUT_MS,
    );

    it(
      "vuelve a pedir los ajustes si sólo falta la protección de push",
      async () => {
        const { code, calls } = await run({
          repoJson: repoJson({
            allowAutoMerge: true,
            deleteBranchOnMerge: true,
            pushProtection: "disabled",
          }),
          rulesetsJson: rulesetSummary(RULESET_NAME),
          rulesetDetailJson: rulesetDetail(),
        });

        expect(code).toBe(0);
        expect(
          calls.filter(isWrite).map((call) => `${call.method} ${call.path}`),
        ).toEqual([`PATCH repos/${REPO}`]);
      },
      REAL_PROCESS_TEST_TIMEOUT_MS,
    );
  });

  describe("repo-settings.sh · ruleset distinto con el mismo nombre", () => {
    it(
      "lo actualiza en su sitio y no crea otro",
      async () => {
        const { code, calls } = await run({
          repoJson: CONFIGURED_REPO_JSON,
          rulesetsJson: rulesetSummary(RULESET_NAME),
          rulesetDetailJson: rulesetDetail({ requiredCheck: "build" }),
        });

        expect(code).toBe(0);
        const writes = calls.filter(isWrite);
        expect(writes).toMatchObject([
          {
            method: "PUT",
            path: `repos/${REPO}/rulesets/${EXISTING_RULESET_ID}`,
          },
        ]);
        const updatedRuleset = writes[0]?.body as RulesetBody;
        expect(
          updatedRuleset.rules.find(
            (rule) => rule.type === "required_status_checks",
          )?.parameters?.required_status_checks,
        ).toEqual([
          { context: "checks", integration_id: GITHUB_ACTIONS_APP_ID },
        ]);
      },
      REAL_PROCESS_TEST_TIMEOUT_MS,
    );

    it(
      "también lo actualiza si sólo cambia quién puede saltárselo",
      async () => {
        const { code, calls } = await run({
          repoJson: CONFIGURED_REPO_JSON,
          rulesetsJson: rulesetSummary(RULESET_NAME),
          rulesetDetailJson: rulesetDetail({ bypassRoleId: 4 }),
        });

        expect(code).toBe(0);
        expect(calls.filter(isWrite).map((call) => call.method)).toEqual([
          "PUT",
        ]);
      },
      REAL_PROCESS_TEST_TIMEOUT_MS,
    );

    it(
      "no toca un ruleset con otro nombre y crea el suyo",
      async () => {
        const { code, calls } = await run({
          repoJson: CONFIGURED_REPO_JSON,
          rulesetsJson: rulesetSummary("otra regla"),
        });

        expect(code).toBe(0);
        expect(calls.filter(isWrite).map((call) => call.method)).toEqual([
          "POST",
        ]);
      },
      REAL_PROCESS_TEST_TIMEOUT_MS,
    );
  });

  describe("repo-settings.sh · errores", () => {
    it(
      "sin gh autenticado sale distinto de 0, dice cómo entrar y no escribe nada",
      async () => {
        const { code, calls, stderr } = await run({ isUnauthenticated: true });

        expect(code).not.toBe(0);
        expect(stderr).toContain("gh auth login");
        expect(calls.filter(isWrite)).toEqual([]);
      },
      REAL_PROCESS_TEST_TIMEOUT_MS,
    );

    it(
      "sin permiso de administración sale distinto de 0, lo dice y no escribe nada",
      async () => {
        const { code, calls, stderr } = await run({
          repoJson: repoJson({ isAdmin: false }),
        });

        expect(code).not.toBe(0);
        expect(stderr).toContain("administración");
        expect(calls.filter(isWrite)).toEqual([]);
      },
      REAL_PROCESS_TEST_TIMEOUT_MS,
    );

    it(
      "ante un 403 de la API sale distinto de 0 e imprime el error de GitHub",
      async () => {
        const { code, stderr } = await run({
          forbiddenCall: `PATCH repos/${REPO}`,
        });

        expect(code).not.toBe(0);
        expect(stderr).toContain(
          "Resource not accessible by personal access token",
        );
      },
      REAL_PROCESS_TEST_TIMEOUT_MS,
    );

    it(
      "si no puede listar los rulesets no lo toma por 'no hay ninguno' ni crea otro",
      async () => {
        const { code, calls, stderr } = await run({
          repoJson: CONFIGURED_REPO_JSON,
          forbiddenCall: `GET repos/${REPO}/rulesets`,
        });

        expect(code).not.toBe(0);
        expect(stderr).toContain("HTTP 403");
        expect(calls.filter(isWrite)).toEqual([]);
      },
      REAL_PROCESS_TEST_TIMEOUT_MS,
    );

    it(
      "si falla a mitad sale distinto de 0, dice qué paso falló y no sigue",
      async () => {
        const { code, calls, stderr } = await run({
          forbiddenCall: `POST repos/${REPO}/rulesets`,
        });

        expect(code).not.toBe(0);
        expect(stderr).toContain("ruleset");
        expect(stderr).toContain("HTTP 403");
        const callRoutes = calls.map((call) => `${call.method} ${call.path}`);
        expect(callRoutes.at(-1)).toBe(`POST repos/${REPO}/rulesets`);
      },
      REAL_PROCESS_TEST_TIMEOUT_MS,
    );
  });
});
