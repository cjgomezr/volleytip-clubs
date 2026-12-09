import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const REPO_ROOT = path.resolve(__dirname, "../..");

/** Los nombres de la infraestructura del repositorio del que se copió este
 * (#3). Un worker que lee "falta el secreto de seadragons-prod" va a buscarlo
 * al proyecto equivocado, así que no pueden volver fuera del historial. */
const INHERITED_NAMES = [
  "seadragons-dev",
  "seadragons-prod",
  "sea-dragons-web",
] as const;

/** Rutas que son historial y nombran los proyectos heredados a propósito.
 * Cada entrada es un pathspec de git con sintaxis glob. */
const EXCLUDED_PATHS = [
  // Los PRDs de las épicas heredadas (E1 a E14).
  "docs/prd/e*.md",
  // La parte heredada del plan; el archivo entero, porque no se parte.
  "docs/plan-maestro.md",
  "docs/design/**",
  "docs/mockups/**",
  "docs/plan-sesion-2026-08-23-cierre-preguntas.md",
  "docs/briefs/**",
  // El PRD de V0 explica el cambio de nombres y nombra los tres.
  "docs/prd/v0-puesta-a-punto.md",
  // Producción reaplica las migraciones en cada merge: no se tocan.
  "supabase/migrations/**",
  // Este mismo test tiene que escribir los nombres que busca.
  "tests/unit/inherited-names.test.ts",
] as const;

const GIT_TIMEOUT_MS = 60_000;
/** Archivo del historial que nombra los tres a propósito: si la búsqueda no
 * los encuentra ahí, el detector está roto y su verde no vale nada. */
const FILE_NAMING_ALL_INHERITED_NAMES = "docs/prd/v0-puesta-a-punto.md";
const GIT_OUTPUT_LIMIT_BYTES = 64 * 1024 * 1024;
/** `git grep` sale con 1 cuando no encuentra nada: no es un error. */
const GIT_GREP_NO_MATCHES_STATUS = 1;

function runGit(args: readonly string[]): {
  status: number | null;
  stdout: string;
} {
  const result = spawnSync("git", args, {
    cwd: REPO_ROOT,
    encoding: "utf8",
    maxBuffer: GIT_OUTPUT_LIMIT_BYTES,
    timeout: GIT_TIMEOUT_MS,
  });
  if (result.error) {
    throw result.error;
  }
  return { status: result.status, stdout: result.stdout };
}

/** Busca en los archivos versionados y en los nuevos sin ignorar, para que
 * un archivo recién escrito falle antes de llegar a un commit. */
function findInheritedNames(
  name: string,
  pathspecs: readonly string[],
): string[] {
  const { status, stdout } = runGit([
    "grep",
    "--untracked",
    "-n",
    "-I",
    "-F",
    "-e",
    name,
    "--",
    ...pathspecs,
  ]);
  if (status === GIT_GREP_NO_MATCHES_STATUS) {
    return [];
  }
  if (status !== 0) {
    throw new Error(`git grep terminó con el código ${String(status)}`);
  }
  return stdout.split("\n").filter((line) => line !== "");
}

function repositoryOutsideExclusions(): string[] {
  return [
    ".",
    ...EXCLUDED_PATHS.map((excluded) => `:(exclude,glob)${excluded}`),
  ];
}

function filesMatching(pathspec: string): string[] {
  const { status, stdout } = runGit(["ls-files", "--", `:(glob)${pathspec}`]);
  if (status !== 0) {
    throw new Error(`git ls-files terminó con el código ${String(status)}`);
  }
  return stdout.split("\n").filter((line) => line !== "");
}

describe("nombres heredados de la infraestructura", () => {
  it(
    "no aparecen en ningún archivo fuera de las rutas excluidas",
    { timeout: GIT_TIMEOUT_MS },
    () => {
      const matches = INHERITED_NAMES.flatMap((name) =>
        findInheritedNames(name, repositoryOutsideExclusions()),
      );

      expect(
        matches,
        `Nombres heredados (archivo:línea:texto):\n${matches.join("\n")}`,
      ).toEqual([]);
    },
  );

  it.each(INHERITED_NAMES)(
    "encuentra %s con su archivo y su línea donde se nombra a propósito",
    { timeout: GIT_TIMEOUT_MS },
    (name) => {
      const matches = findInheritedNames(name, [
        FILE_NAMING_ALL_INHERITED_NAMES,
      ]);

      expect(matches).toContainEqual(
        expect.stringMatching(
          new RegExp(`^${FILE_NAMING_ALL_INHERITED_NAMES}:\\d+:.*${name}`),
        ),
      );
    },
  );

  it.each(["package.json", "package-lock.json"])(
    "%s se llama volleytip-clubs",
    (file) => {
      const manifest: unknown = JSON.parse(
        readFileSync(path.join(REPO_ROOT, file), "utf8"),
      );

      expect(manifest).toMatchObject({ name: "volleytip-clubs" });
    },
  );

  it.each(EXCLUDED_PATHS)(
    "la exclusión %s apunta a algún archivo del repositorio",
    (excluded) => {
      expect(filesMatching(excluded)).not.toEqual([]);
    },
  );
});
