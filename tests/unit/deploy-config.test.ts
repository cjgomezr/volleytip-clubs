import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { z } from "zod";

const VERCEL_CONFIG_PATH = "vercel.json";

/** Washington D. C. Los dos proyectos de Supabase viven en `us-east-1`, así que
 * cualquier otra región de funciones alejaría cada consulta de la base.
 * Ver `docs/prd/e16a-entornos-y-despliegue.md`, RF-2. */
const US_EAST_FUNCTION_REGION = "iad1";

const vercelConfigSchema = z.object({
  regions: z.array(z.string()),
  framework: z.string(),
});

function readVercelConfig(): z.infer<typeof vercelConfigSchema> {
  const raw: unknown = JSON.parse(readFileSync(VERCEL_CONFIG_PATH, "utf-8"));
  return vercelConfigSchema.parse(raw);
}

describe("configuración de despliegue", () => {
  it("declara iad1 como la única región de funciones", () => {
    expect(readVercelConfig().regions).toEqual([US_EAST_FUNCTION_REGION]);
  });

  // La región se eligió a mano en el panel de Vercel el 9 de septiembre de
  // 2026, porque su importador ya no la pregunta. Declararla en el repositorio
  // es lo que impide que el próximo proyecto, o un cambio de panel, la deje
  // otra vez en Estados Unidos sin que nadie se entere.
  it("declara el framework para que el repositorio no dependa del panel", () => {
    expect(readVercelConfig().framework).toBe("nextjs");
  });
});
