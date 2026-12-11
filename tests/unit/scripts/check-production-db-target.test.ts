import { spawn } from "node:child_process";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  DEVELOPMENT_SUPABASE_PROJECT_REF,
  PRODUCTION_SUPABASE_PROJECT_REF,
} from "../../../src/lib/supabase/environment-guard";

const REPO_ROOT = path.resolve(__dirname, "../../..");
const CHECK_SCRIPT = path.join(
  REPO_ROOT,
  "scripts/check-production-db-target.sh",
);

/** Contraseña de juguete con caracteres que un parser ingenuo partiría mal
 * (`:` y una `@` codificada como libpq exige), para comprobar a la vez que el ref se lee bien y que ninguna
 * parte de ella acaba en la salida. */
const TEST_PASSWORD = "s3cr3t:p%40ss-word";
const PASSWORD_FRAGMENTS = ["s3cr3t", "p%40ss-word"];
const UNKNOWN_REF = "qwertyuiopasdfghjklz";

interface RunResult {
  code: number | null;
  output: string;
}

function runCheck(databaseUrl: string | undefined): Promise<RunResult> {
  const env: NodeJS.ProcessEnv = { ...process.env };
  delete env.DATABASE_URL;
  if (databaseUrl !== undefined) {
    env.DATABASE_URL = databaseUrl;
  }
  return new Promise((resolve, reject) => {
    const child = spawn("bash", [CHECK_SCRIPT], {
      cwd: REPO_ROOT,
      env,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let output = "";
    const collect = (chunk: Buffer): void => {
      output += chunk.toString();
    };
    child.stdout.on("data", collect);
    child.stderr.on("data", collect);
    child.on("error", reject);
    child.on("close", (code) => resolve({ code, output }));
  });
}

function poolerUrl(ref: string): string {
  return `postgresql://postgres.${ref}:${TEST_PASSWORD}@aws-0-ap-southeast-2.pooler.supabase.com:5432/postgres`;
}

function directUrl(ref: string): string {
  return `postgresql://postgres:${TEST_PASSWORD}@db.${ref}.supabase.co:5432/postgres`;
}

function expectNoSecretIn(output: string, databaseUrl: string): void {
  if (databaseUrl.length > 0) {
    expect(output).not.toContain(databaseUrl);
  }
  for (const fragment of PASSWORD_FRAGMENTS) {
    expect(output).not.toContain(fragment);
  }
}

describe("check-production-db-target.sh", () => {
  it("acepta la cadena del pooler con el ref de producción", async () => {
    const url = poolerUrl(PRODUCTION_SUPABASE_PROJECT_REF);

    const result = await runCheck(url);

    expect(result.code).toBe(0);
    expectNoSecretIn(result.output, url);
  });

  it("acepta la cadena directa con el ref de producción", async () => {
    const url = directUrl(PRODUCTION_SUPABASE_PROJECT_REF);

    const result = await runCheck(url);

    expect(result.code).toBe(0);
    expectNoSecretIn(result.output, url);
  });

  it.each([
    ["pooler", poolerUrl],
    ["directa", directUrl],
  ])(
    "rechaza la cadena %s de volleytip-clubs-dev diciendo que no apunta a producción",
    async (_label, buildUrl) => {
      const url = buildUrl(DEVELOPMENT_SUPABASE_PROJECT_REF);

      const result = await runCheck(url);

      expect(result.code).not.toBe(0);
      expect(result.output).toContain("SUPABASE_PRODUCTION_DB_URL");
      expect(result.output).toContain("no apunta a volleytip-clubs-prod");
      expectNoSecretIn(result.output, url);
    },
  );

  it("rechaza un ref desconocido diciendo que no apunta a producción", async () => {
    const url = poolerUrl(UNKNOWN_REF);

    const result = await runCheck(url);

    expect(result.code).not.toBe(0);
    expect(result.output).toContain("no apunta a volleytip-clubs-prod");
    expectNoSecretIn(result.output, url);
  });

  it("rechaza la cadena vacía con un mensaje que nombra el secreto", async () => {
    const result = await runCheck("");

    expect(result.code).not.toBe(0);
    expect(result.output).toContain("SUPABASE_PRODUCTION_DB_URL");
    expect(result.output).not.toMatch(/sed:|psql:|unbound variable/);
  });

  it("rechaza la variable ausente con el mismo mensaje propio", async () => {
    const result = await runCheck(undefined);

    expect(result.code).not.toBe(0);
    expect(result.output).toContain("SUPABASE_PRODUCTION_DB_URL");
    expect(result.output).not.toMatch(/sed:|psql:|unbound variable/);
  });

  it("rechaza una cadena que no es una URL con un mensaje propio", async () => {
    const notAUrl = `${TEST_PASSWORD} no es una cadena de conexión`;

    const result = await runCheck(notAUrl);

    expect(result.code).not.toBe(0);
    expect(result.output).toContain("no es una cadena de conexión");
    expect(result.output).not.toMatch(/sed:|psql:|unbound variable/);
    expectNoSecretIn(result.output, notAUrl);
  });

  it("rechaza una URL de Postgres que no es de Supabase", async () => {
    const url = `postgresql://postgres:${TEST_PASSWORD}@localhost:5432/postgres`;

    const result = await runCheck(url);

    expect(result.code).not.toBe(0);
    expect(result.output).toContain("no apunta a volleytip-clubs-prod");
    expectNoSecretIn(result.output, url);
  });

  // libpq corta las credenciales en la primera `@`, acepta una lista de hosts
  // separada por comas y deja que `?host=` o `?hostaddr=` reemplacen el host.
  // Cualquiera de las tres haría que psql conectara a dev con el ref de
  // producción escrito en otra parte de la cadena.
  it.each([
    [
      "una @ en la query que esconde el host real",
      `postgresql://postgres:${TEST_PASSWORD}@db.${DEVELOPMENT_SUPABASE_PROJECT_REF}.supabase.co:5432/postgres?application_name=a@db.${PRODUCTION_SUPABASE_PROJECT_REF}.supabase.co`,
    ],
    [
      "una coma codificada en el host, que libpq lee como lista de hosts",
      `postgresql://postgres.${PRODUCTION_SUPABASE_PROJECT_REF}:${TEST_PASSWORD}@evil.example.com%2Caws-0.pooler.supabase.com:5432/postgres`,
    ],
    [
      "cualquier otro porcentaje en el host",
      `postgresql://postgres.${PRODUCTION_SUPABASE_PROJECT_REF}:${TEST_PASSWORD}@aws-0%2Epooler.supabase.com:5432/postgres`,
    ],
    [
      "un sslmode que deja viajar la contraseña sin cifrar",
      `${poolerUrl(PRODUCTION_SUPABASE_PROJECT_REF)}?sslmode=disable`,
    ],
    [
      "una lista de hosts",
      `postgresql://postgres.${PRODUCTION_SUPABASE_PROJECT_REF}:${TEST_PASSWORD}@db.${DEVELOPMENT_SUPABASE_PROJECT_REF}.supabase.co,aws-0.pooler.supabase.com/postgres`,
    ],
    [
      "un ?host= que reemplaza el host",
      `postgresql://postgres.${PRODUCTION_SUPABASE_PROJECT_REF}:${TEST_PASSWORD}@aws-0.pooler.supabase.com:5432/postgres?host=db.${DEVELOPMENT_SUPABASE_PROJECT_REF}.supabase.co`,
    ],
    [
      "un ?hostaddr= que reemplaza el host",
      `postgresql://postgres.${PRODUCTION_SUPABASE_PROJECT_REF}:${TEST_PASSWORD}@aws-0.pooler.supabase.com:5432/postgres?sslmode=require&hostaddr=10.0.0.1`,
    ],
    [
      "un ?user= que cambia el proyecto al que enruta el pooler",
      `${poolerUrl(PRODUCTION_SUPABASE_PROJECT_REF)}?user=postgres.${DEVELOPMENT_SUPABASE_PROJECT_REF}`,
    ],
    [
      "una clave de la query codificada que libpq lee como host",
      `${directUrl(PRODUCTION_SUPABASE_PROJECT_REF)}?h%6Fst=evil.example.com`,
    ],
  ])("rechaza %s aunque el ref de producción aparezca", async (_label, url) => {
    const result = await runCheck(url);

    expect(result.code).not.toBe(0);
    expect(result.output).toContain("SUPABASE_PRODUCTION_DB_URL");
    expectNoSecretIn(result.output, url);
  });

  it("acepta parámetros de query que no tocan el host", async () => {
    const url = `${poolerUrl(PRODUCTION_SUPABASE_PROJECT_REF)}?sslmode=require`;

    const result = await runCheck(url);

    expect(result.code).toBe(0);
    expectNoSecretIn(result.output, url);
  });
});
