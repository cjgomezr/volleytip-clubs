import { describe, expect, it } from "vitest";
import { SUPABASE_URL_ENV } from "@/lib/supabase/config";
import {
  DEVELOPMENT_SUPABASE_PROJECT_REF,
  assertTestSupabaseEnvironment,
  checkTestSupabaseEnvironment,
} from "@/lib/supabase/environment-guard";

/** Ref de `volleytip-clubs-prod`, escrito a mano y no importado del guardia: si se
 * importara, el test seguiría en verde con la constante equivocada. Es
 * público, viaja en el host de cada petición del navegador. */
const PRODUCTION_SUPABASE_PROJECT_REF = "zgnniwdivhhlepytzsms";

describe("guardia de entorno de tests", () => {
  it("falla cuando la URL de Supabase configurada no es la del proyecto de desarrollo", () => {
    const env = { [SUPABASE_URL_ENV]: "https://otro-proyecto.supabase.co" };

    const check = checkTestSupabaseEnvironment(env);

    expect(check.kind).toBe("wrong-project");
  });

  it("pasa con la URL del proyecto de desarrollo declarado", () => {
    const env = {
      [SUPABASE_URL_ENV]: `https://${DEVELOPMENT_SUPABASE_PROJECT_REF}.supabase.co`,
    };

    expect(checkTestSupabaseEnvironment(env)).toEqual({ kind: "ok" });
    expect(() => assertTestSupabaseEnvironment(env)).not.toThrow();
  });

  // Desde el issue #149 CI lleva credenciales de escritura, así que un secreto
  // mal pegado ya no es una hipótesis: es la forma en la que la suite podría
  // escribir en la base del club. Que el mensaje diga "producción" y no "otro
  // proyecto" es la diferencia entre entenderlo de un vistazo y depurarlo.
  it("nombra el proyecto de producción cuando la URL configurada apunta a él", () => {
    const env = {
      [SUPABASE_URL_ENV]: `https://${PRODUCTION_SUPABASE_PROJECT_REF}.supabase.co`,
    };

    const check = checkTestSupabaseEnvironment(env);

    expect(check.kind).toBe("wrong-project");
    if (check.kind === "wrong-project") {
      expect(check.message).toContain("volleytip-clubs-prod");
      expect(check.message).toContain(PRODUCTION_SUPABASE_PROJECT_REF);
    }
    expect(() => assertTestSupabaseEnvironment(env)).toThrowError(
      /volleytip-clubs-prod/,
    );
  });

  it("pasa cuando no hay ninguna URL de Supabase configurada", () => {
    expect(checkTestSupabaseEnvironment({})).toEqual({ kind: "ok" });
  });

  it("falla cuando el ref de desarrollo aparece como subcadena pero no es el host", () => {
    const env = {
      [SUPABASE_URL_ENV]: `https://evil.example.com/${DEVELOPMENT_SUPABASE_PROJECT_REF}`,
    };

    expect(checkTestSupabaseEnvironment(env).kind).toBe("wrong-project");
  });

  // #447: el Supabase local de la CLI (`npm run db:start`) es un destino
  // soportado. Se aceptan sólo sus dos orígenes exactos: ni otro puerto, ni
  // https, ni otra dirección de loopback.
  it.each(["http://127.0.0.1:54321", "http://localhost:54321"])(
    "pasa con el Supabase local de la CLI en %s",
    (url) => {
      const env = { [SUPABASE_URL_ENV]: url };

      expect(checkTestSupabaseEnvironment(env)).toEqual({ kind: "ok" });
      expect(() => assertTestSupabaseEnvironment(env)).not.toThrow();
    },
  );

  it.each([
    "http://localhost:3000",
    "https://localhost:54321",
    "http://127.0.0.2:54321",
    "http://localhost",
  ])("falla con %s, que no es el origen del Supabase local", (url) => {
    const env = { [SUPABASE_URL_ENV]: url };

    expect(checkTestSupabaseEnvironment(env).kind).toBe("wrong-project");
  });

  it("nombra el proyecto de desarrollo como el permitido cuando la URL apunta a otro", () => {
    const env = { [SUPABASE_URL_ENV]: "https://otro-proyecto.supabase.co" };

    const check = checkTestSupabaseEnvironment(env);

    expect(check.kind).toBe("wrong-project");
    if (check.kind === "wrong-project") {
      expect(check.message).toContain(
        `volleytip-clubs-dev, ${DEVELOPMENT_SUPABASE_PROJECT_REF}`,
      );
    }
  });

  it("dice en el error que el Supabase local también se admite", () => {
    const env = { [SUPABASE_URL_ENV]: "https://otro-proyecto.supabase.co" };

    const check = checkTestSupabaseEnvironment(env);

    expect(check.kind).toBe("wrong-project");
    if (check.kind === "wrong-project") {
      expect(check.message).toContain("http://127.0.0.1:54321");
    }
  });

  it("falla cuando la URL configurada no es una URL válida", () => {
    const env = { [SUPABASE_URL_ENV]: "no-es-una-url" };

    expect(checkTestSupabaseEnvironment(env).kind).toBe("wrong-project");
  });

  it("falla con un mensaje que nombra la variable culpable, sin imprimir su valor", () => {
    const productionLookingUrl =
      "https://ref-secreto-de-produccion.supabase.co";
    const env = { [SUPABASE_URL_ENV]: productionLookingUrl };

    const check = checkTestSupabaseEnvironment(env);

    expect(check.kind).toBe("wrong-project");
    if (check.kind === "wrong-project") {
      expect(check.message).toContain(SUPABASE_URL_ENV);
      expect(check.message).not.toContain(productionLookingUrl);
    }

    expect(() => assertTestSupabaseEnvironment(env)).toThrowError(
      expect.objectContaining({
        message: expect.stringContaining(SUPABASE_URL_ENV),
      }),
    );
  });
});
