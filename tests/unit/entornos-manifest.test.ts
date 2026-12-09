import { describe, expect, it } from "vitest";
import {
  ENVIRONMENT_NAMES,
  type EnvironmentManifest,
  environmentsFor,
  findScopeViolations,
  findVariablesWithoutEnvironment,
  parseEnvironmentManifest,
  readEnvironmentManifest,
  secretVariableNames,
  variablesFromSource,
} from "../../scripts/lib/entornos-manifest";
import {
  CI_ONLY_SECRET_ENV_VARS,
  PLATFORM_INJECTED_ENV_VARS,
  PRODUCTION_ONLY_ENV_VARS,
  readEnvExampleNames,
} from "../support/env-vars";

const PRODUCTION_SOURCE = "volleytip-clubs-prod";
const DEVELOPMENT_SOURCE = "volleytip-clubs-dev";
const LOCAL_SUPABASE_SOURCE = "supabase-local";
const RESEND_SOURCE = "resend";

/** Entornos del manifiesto sintético, con las mismas decisiones que el real:
 * preview no escribe, CI sí desde el issue #149. */
const ENVIRONMENTS = {
  local: {
    where: "un .env.local",
    allowsProductionSources: false,
    allowsWriteCredentials: true,
    whyWriteCredentials: "es la máquina de quien desarrolla",
  },
  preview: {
    where: "el ámbito Preview de Vercel",
    allowsProductionSources: false,
    allowsWriteCredentials: false,
  },
  production: {
    where: "el ámbito Production de Vercel",
    allowsProductionSources: true,
    allowsWriteCredentials: true,
    whyWriteCredentials: "es el despliegue que sirve a los socios",
  },
  ci: {
    where: "los secretos de Actions",
    allowsProductionSources: false,
    allowsWriteCredentials: true,
    whyWriteCredentials: "el guardia de entorno sólo admite desarrollo",
  },
  "ci-produccion": {
    where: "los secretos del entorno Production de Actions",
    allowsProductionSources: true,
    allowsWriteCredentials: true,
    whyWriteCredentials: "es por donde las migraciones llegan a producción",
  },
} as const;

/** Manifiesto mínimo y sano, para poder alterar una sola cosa en cada test y
 * saber que el fallo viene de esa cosa. */
function buildManifest(
  variables: EnvironmentManifest["variables"],
): EnvironmentManifest {
  return parseEnvironmentManifest({
    environments: ENVIRONMENTS,
    sources: {
      [DEVELOPMENT_SOURCE]: { production: false },
      [PRODUCTION_SOURCE]: { production: true },
    },
    variables,
  });
}

function requireVariable(
  manifest: EnvironmentManifest,
  name: string,
): EnvironmentManifest["variables"][string] {
  const variable = manifest.variables[name];
  if (variable === undefined) {
    throw new Error(`el manifiesto no declara ${name}`);
  }
  return variable;
}

function scopes(
  overrides: Partial<Record<(typeof ENVIRONMENT_NAMES)[number], string | null>>,
): Record<string, string | null> {
  return {
    local: null,
    preview: null,
    production: null,
    ci: null,
    "ci-produccion": null,
    ...overrides,
  };
}

describe("manifiesto de entornos", () => {
  it("se lee y valida sin errores", () => {
    expect(() => readEnvironmentManifest()).not.toThrow();
  });

  it("el conjunto de preview no contiene ninguna variable marcada como de producción", () => {
    const violations = findScopeViolations(readEnvironmentManifest());

    expect(
      violations.map((violation) => violation.message),
      violations.map((violation) => violation.message).join("\n"),
    ).toEqual([]);
  });

  it("falla nombrando la variable cuando se cuela una de producción en preview", () => {
    const manifest = buildManifest({
      NEXT_PUBLIC_SUPABASE_URL: {
        secret: false,
        writeCredential: false,
        scopes: scopes({
          preview: PRODUCTION_SOURCE,
          production: PRODUCTION_SOURCE,
        }),
      },
    });

    const violations = findScopeViolations(manifest);

    expect(violations).toHaveLength(1);
    expect(violations[0]?.variable).toBe("NEXT_PUBLIC_SUPABASE_URL");
    expect(violations[0]?.environment).toBe("preview");
    expect(violations[0]?.message).toContain("NEXT_PUBLIC_SUPABASE_URL");
  });

  it("acepta una credencial de producción en el entorno de producción", () => {
    const manifest = buildManifest({
      NEXT_PUBLIC_SUPABASE_URL: {
        secret: false,
        writeCredential: false,
        scopes: scopes({
          preview: DEVELOPMENT_SOURCE,
          production: PRODUCTION_SOURCE,
        }),
      },
    });

    expect(findScopeViolations(manifest)).toEqual([]);
  });

  it("falla nombrando la variable cuando una credencial de escritura llega a preview", () => {
    const manifest = buildManifest({
      SUPABASE_SERVICE_ROLE_KEY: {
        secret: true,
        writeCredential: true,
        scopes: scopes({ preview: DEVELOPMENT_SOURCE }),
      },
    });

    const violations = findScopeViolations(manifest);

    expect(violations).toHaveLength(1);
    expect(violations[0]?.message).toContain("SUPABASE_SERVICE_ROLE_KEY");
    expect(violations[0]?.message).toContain("escritura");
  });

  // Las tres que necesita un runner para abrir una sesión de verdad: sin
  // ellas, las pruebas que viven detrás del login se saltan y el check sale
  // verde sin haber probado nada (issue #149).
  it("acepta las tres credenciales de desarrollo en CI", () => {
    const manifest = buildManifest({
      NEXT_PUBLIC_SUPABASE_URL: {
        secret: false,
        writeCredential: false,
        scopes: scopes({ ci: DEVELOPMENT_SOURCE }),
      },
      NEXT_PUBLIC_SUPABASE_ANON_KEY: {
        secret: false,
        writeCredential: false,
        scopes: scopes({ ci: DEVELOPMENT_SOURCE }),
      },
      SUPABASE_SERVICE_ROLE_KEY: {
        secret: true,
        writeCredential: true,
        scopes: scopes({ ci: DEVELOPMENT_SOURCE }),
      },
    });

    expect(findScopeViolations(manifest)).toEqual([]);
  });

  it("falla nombrando la variable cuando un origen de producción llega a CI", () => {
    const manifest = buildManifest({
      SUPABASE_SERVICE_ROLE_KEY: {
        secret: true,
        writeCredential: true,
        scopes: scopes({ ci: PRODUCTION_SOURCE }),
      },
    });

    const violations = findScopeViolations(manifest);

    expect(violations).toHaveLength(1);
    expect(violations[0]?.variable).toBe("SUPABASE_SERVICE_ROLE_KEY");
    expect(violations[0]?.environment).toBe("ci");
    expect(violations[0]?.message).toContain("SUPABASE_SERVICE_ROLE_KEY");
  });

  // Admitir credenciales de escritura es la decisión que más caro cuesta
  // equivocar, así que el manifiesto no la deja tomar en silencio: quien la
  // encienda tiene que escribir qué control la compensa.
  it("rechaza un entorno que admite credenciales de escritura sin decir por qué", () => {
    expect(() =>
      parseEnvironmentManifest({
        environments: {
          ...ENVIRONMENTS,
          preview: {
            where: "el ámbito Preview de Vercel",
            allowsProductionSources: false,
            allowsWriteCredentials: true,
          },
        },
        sources: { [DEVELOPMENT_SOURCE]: { production: false } },
        variables: {},
      }),
    ).toThrowError(/preview/);
  });

  it("rechaza un manifiesto que usa un origen que no declara", () => {
    expect(() =>
      buildManifest({
        UNA_VARIABLE: {
          secret: false,
          writeCredential: false,
          scopes: scopes({ local: "un-origen-inventado" }),
        },
      }),
    ).toThrowError(/un-origen-inventado/);
  });

  it("obliga a declarar todos los entornos de cada variable, aunque sea con null", () => {
    expect(() =>
      buildManifest({
        UNA_VARIABLE: {
          secret: false,
          writeCredential: false,
          // Sin `ci`: omitir un entorno sería decidir por descuido.
          scopes: {
            local: DEVELOPMENT_SOURCE,
            preview: null,
            production: null,
            "ci-produccion": null,
          },
        } as never,
      }),
    ).toThrow();
  });

  it("toda variable de .env.example está asignada a al menos un entorno", () => {
    const manifest = readEnvironmentManifest();

    const missing = [...readEnvExampleNames()].filter(
      (name) => environmentsFor(manifest, name).length === 0,
    );

    expect(
      missing,
      `sin entorno en ${JSON.stringify(missing)}: añádelas a entornos.json`,
    ).toEqual([]);
  });

  it("no declara ninguna variable huérfana, sin un solo entorno", () => {
    expect(findVariablesWithoutEnvironment(readEnvironmentManifest())).toEqual(
      [],
    );
  });

  it("no declara ninguna variable que no exista ni en .env.example, ni en la plataforma, ni en los secretos de CI", () => {
    const manifest = readEnvironmentManifest();
    const known = new Set<string>([
      ...readEnvExampleNames(),
      ...PLATFORM_INJECTED_ENV_VARS,
      ...CI_ONLY_SECRET_ENV_VARS,
      ...PRODUCTION_ONLY_ENV_VARS,
    ]);

    const unknown = Object.keys(manifest.variables).filter(
      (name) => !known.has(name),
    );

    expect(unknown, `sobran en entornos.json: ${unknown.join(", ")}`).toEqual(
      [],
    );
  });

  // `ci` son los secretos del repositorio, que cualquier workflow puede leer,
  // incluido el que construye un PR. `ci-produccion` son los del entorno
  // Production de Actions, que sólo recibe el job que declara ese entorno.
  // Distinguirlos es lo que permite que las migraciones lleguen a producción
  // (issue #94) sin abrirle producción a todo lo que corra en Actions.
  it("sólo producción y el entorno protegido de Actions admiten credenciales del proyecto de producción", () => {
    const manifest = readEnvironmentManifest();

    const permissive = ENVIRONMENT_NAMES.filter(
      (name) => manifest.environments[name]?.allowsProductionSources === true,
    );

    expect(permissive).toEqual(["production", "ci-produccion"]);
  });

  // Un preview de un fork se construye con las variables del ámbito Preview.
  // Si ahí no hay ninguna credencial de escritura, el fork tampoco puede
  // recibirla: la garantía es de construcción, no de confianza.
  it("preview no lleva ninguna credencial de escritura, ni siquiera de desarrollo", () => {
    const manifest = readEnvironmentManifest();

    const writers = Object.entries(manifest.variables)
      .filter(([, variable]) => variable.writeCredential)
      .filter(([name]) => environmentsFor(manifest, name).includes("preview"))
      .map(([name]) => name);

    expect(writers).toEqual([]);
  });

  it("ninguna variable secreta lleva el prefijo NEXT_PUBLIC_", () => {
    for (const name of secretVariableNames(readEnvironmentManifest())) {
      expect(name.startsWith("NEXT_PUBLIC_")).toBe(false);
    }
  });

  it("marca como secreta la llave de servicio, el token de cuenta, las conexiones a desarrollo y a producción, la clave de Resend y las dos de Stripe", () => {
    expect(secretVariableNames(readEnvironmentManifest())).toEqual([
      "SUPABASE_SERVICE_ROLE_KEY",
      "SUPABASE_ACCESS_TOKEN",
      "SUPABASE_DEV_DB_URL",
      "SUPABASE_PRODUCTION_DB_URL",
      "RESEND_API_KEY",
      "STRIPE_SECRET_KEY",
      "STRIPE_WEBHOOK_SECRET",
    ]);
  });
});

// Las reglas de arriba se apoyan en marcas del propio manifiesto, así que
// apagar una marca apagaría la regla que la usa y la suite seguiría en verde
// con la URL de producción en preview. Esto fija las decisiones, no la
// mecánica: cambiarlas exige tocar este test, que es donde hay que discutirlas.
describe("decisiones que el manifiesto no puede cambiar en silencio", () => {
  // Resend entró en la lista con el issue #137, a propósito: marcar su origen
  // como de producción es lo que deja a la regla 1 impedir sola que la clave
  // llegue a un preview, que no debe mandar correos de verdad.
  it("sólo volleytip-clubs-prod y Resend cuentan como origen de producción", () => {
    const { sources } = readEnvironmentManifest();

    expect(
      Object.entries(sources)
        .filter(([, rules]) => rules.production)
        .map(([name]) => name),
    ).toEqual([PRODUCTION_SOURCE, RESEND_SOURCE]);
  });

  // #3: el repositorio se copió de otro proyecto. Un `where` con el nombre
  // viejo manda a quien busca un secreto al proyecto equivocado.
  it("nombra los proyectos de Supabase, Vercel y GitHub de VolleyTip", () => {
    const { sources, environments } = readEnvironmentManifest();

    expect(Object.keys(sources)).toEqual(
      expect.arrayContaining(["volleytip-clubs-dev", "volleytip-clubs-prod"]),
    );
    expect(environments.preview.where).toContain(
      "Vercel, proyecto volleytip-clubs,",
    );
    expect(environments.production.where).toContain(
      "Vercel, proyecto volleytip-clubs,",
    );
    expect(environments.ci.where).toContain(
      "GitHub, repositorio volleytip-clubs,",
    );
    expect(environments["ci-produccion"].where).toContain(
      "GitHub, repositorio volleytip-clubs,",
    );
  });

  it("la clave de Resend es secreta, sólo vive en producción y sale de Resend", () => {
    const manifest = readEnvironmentManifest();
    const resendApiKey = manifest.variables["RESEND_API_KEY"];

    expect(resendApiKey?.secret).toBe(true);
    expect(environmentsFor(manifest, "RESEND_API_KEY")).toEqual(["production"]);
    expect(resendApiKey?.scopes.production).toBe(RESEND_SOURCE);
  });

  // La dirección del remitente sale en la cabecera de cada correo: no es un
  // secreto. Pero sólo sirve con un dominio verificado en esa cuenta de Resend,
  // así que vive donde vive la clave y en ningún otro sitio.
  it("el remitente no es secreto y vive donde vive la clave de Resend", () => {
    const manifest = readEnvironmentManifest();

    expect(manifest.variables["EMAIL_FROM"]?.secret).toBe(false);
    expect(environmentsFor(manifest, "EMAIL_FROM")).toEqual(["production"]);
    expect(manifest.variables["EMAIL_FROM"]?.scopes.production).toBe(
      RESEND_SOURCE,
    );
  });

  // El tope de procesos de `npm test` (#23) lo pone quien desarrolla en su
  // máquina cuando el cálculo se queda largo. CI no lo lleva: allí manda el
  // cálculo, que da 3.
  it("el tope de procesos de npm test es local del desarrollador y no es secreto", () => {
    const manifest = readEnvironmentManifest();

    expect(manifest.variables["TEST_MAX_WORKERS"]?.secret).toBe(false);
    expect(environmentsFor(manifest, "TEST_MAX_WORKERS")).toEqual(["local"]);
    expect(manifest.variables["TEST_MAX_WORKERS"]?.scopes.local).toBe(
      "developer",
    );
  });

  it.each(["preview", "local", "ci"] as const)(
    "la regla 1 deja en rojo la clave de Resend si alguien la pone en %s",
    (environment) => {
      const manifest = readEnvironmentManifest();
      const resendApiKey = requireVariable(manifest, "RESEND_API_KEY");
      const tampered: EnvironmentManifest = {
        ...manifest,
        variables: {
          ...manifest.variables,
          RESEND_API_KEY: {
            ...resendApiKey,
            scopes: { ...resendApiKey.scopes, [environment]: RESEND_SOURCE },
          },
        },
      };

      const violations = findScopeViolations(tampered);

      expect(violations).toEqual([
        expect.objectContaining({ variable: "RESEND_API_KEY", environment }),
      ]);
    },
  );

  // Sin fijarlo, encender `preview.allowsWriteCredentials` apagaría esa mitad
  // de la regla sin que nada se pusiera rojo. `ci` entró en la lista con el
  // issue #149, y el control que lo compensa es el guardia de entorno.
  it("todos los entornos menos preview admiten credenciales de escritura", () => {
    const { environments } = readEnvironmentManifest();

    expect(
      ENVIRONMENT_NAMES.filter(
        (name) => environments[name]?.allowsWriteCredentials,
      ),
    ).toEqual(["local", "production", "ci", "ci-produccion"]);
  });

  // El criterio del issue #149 sigue en pie: sin estas tres en el runner, las
  // pruebas que viven detrás de la sesión se saltan y su check sale verde sin
  // decidir nada. Desde el #538 salen del Supabase local que levanta cada
  // corrida, no de volleytip-clubs-dev.
  it("CI recibe las tres credenciales de Supabase de su base local, y ninguna de desarrollo", () => {
    const manifest = readEnvironmentManifest();

    expect(variablesFromSource(manifest, "ci", LOCAL_SUPABASE_SOURCE)).toEqual([
      "NEXT_PUBLIC_SUPABASE_URL",
      "NEXT_PUBLIC_SUPABASE_ANON_KEY",
      "SUPABASE_SERVICE_ROLE_KEY",
    ]);
    expect(variablesFromSource(manifest, "ci", DEVELOPMENT_SOURCE)).toEqual([]);
    expect(variablesFromSource(manifest, "ci", PRODUCTION_SOURCE)).toEqual([]);
  });

  it("las máquinas de quien desarrolla siguen usando volleytip-clubs-dev", () => {
    const manifest = readEnvironmentManifest();

    expect(variablesFromSource(manifest, "local", DEVELOPMENT_SOURCE)).toEqual(
      expect.arrayContaining([
        "NEXT_PUBLIC_SUPABASE_URL",
        "NEXT_PUBLIC_SUPABASE_ANON_KEY",
        "SUPABASE_SERVICE_ROLE_KEY",
      ]),
    );
  });

  // Sus llaves las genera la CLI en cada corrida y mueren con el runner: no
  // viven en ningún sitio donde rotarlas, y la tabla de rotación no debe
  // mandar a nadie a buscarlas.
  it("el Supabase local de CI es un origen por corrida y no de producción", () => {
    const localSupabase =
      readEnvironmentManifest().sources[LOCAL_SUPABASE_SOURCE];

    expect(localSupabase).toEqual({ production: false, perRun: true });
  });

  it("volleytip-clubs-dev no es un origen por corrida", () => {
    expect(readEnvironmentManifest().sources[DEVELOPMENT_SOURCE]?.perRun).toBe(
      false,
    );
  });

  // El porqué vive en el manifiesto y no sólo en el PR que lo cambió: la
  // siguiente persona que quiera aflojar una regla merece encontrarse con el
  // razonamiento antes que con el interruptor.
  it("cada entorno que admite credenciales de escritura explica por qué", () => {
    const { environments } = readEnvironmentManifest();

    for (const name of ENVIRONMENT_NAMES) {
      const environment = environments[name];
      if (!environment?.allowsWriteCredentials) {
        continue;
      }
      expect(
        environment.whyWriteCredentials,
        `el entorno ${name} admite escritura sin decir por qué`,
      ).toBeTruthy();
    }
  });

  it("el porqué de CI dice que escribe en su Supabase local y nombra el guardia de entorno", () => {
    const ci = readEnvironmentManifest().environments.ci;

    expect(ci?.whyWriteCredentials).toContain("Supabase local");
    expect(ci?.whyWriteCredentials).toContain("environment-guard");
    expect(ci?.whyWriteCredentials).not.toMatch(
      /escribe en volleytip-clubs-dev/,
    );
  });

  // La credencial con la que el workflow del issue #94 aplica migraciones en
  // producción. Es la más peligrosa del proyecto: escribe en el esquema de la
  // base con datos reales. No existe en ninguna máquina ni en ningún ámbito de
  // Vercel, y tampoco en los secretos generales del repositorio.
  it("la conexión a producción sólo vive en el entorno protegido de Actions", () => {
    const manifest = readEnvironmentManifest();

    expect(environmentsFor(manifest, "SUPABASE_PRODUCTION_DB_URL")).toEqual([
      "ci-produccion",
    ]);
    expect(
      manifest.variables["SUPABASE_PRODUCTION_DB_URL"]?.scopes["ci-produccion"],
    ).toBe(PRODUCTION_SOURCE);
  });

  it("los secretos generales del repositorio no llevan ninguna credencial de producción", () => {
    // El ámbito `ci` lo lee cualquier workflow, el del PR incluido. Lo que
    // llegue ahí deja de estar separado de preview en la práctica.
    const manifest = readEnvironmentManifest();

    const desdeProduccion = Object.entries(manifest.variables)
      .filter(([, variable]) => {
        const source = variable.scopes.ci;
        return (
          source !== null &&
          source !== undefined &&
          manifest.sources[source]?.production === true
        );
      })
      .map(([name]) => name);

    expect(desdeProduccion).toEqual([]);
  });

  it("la llave de servicio y el token de cuenta son credenciales de escritura", () => {
    const { variables } = readEnvironmentManifest();

    expect(variables["SUPABASE_SERVICE_ROLE_KEY"]?.writeCredential).toBe(true);
    expect(variables["SUPABASE_ACCESS_TOKEN"]?.writeCredential).toBe(true);
  });

  it("preview apunta a desarrollo y producción a producción", () => {
    const { variables } = readEnvironmentManifest();

    for (const name of [
      "NEXT_PUBLIC_SUPABASE_URL",
      "NEXT_PUBLIC_SUPABASE_ANON_KEY",
    ]) {
      expect(variables[name]?.scopes.preview).toBe(DEVELOPMENT_SOURCE);
      expect(variables[name]?.scopes.production).toBe(PRODUCTION_SOURCE);
    }
  });

  it("la llave de servicio no existe en preview y en producción es la de producción", () => {
    const serviceRoleKey =
      readEnvironmentManifest().variables["SUPABASE_SERVICE_ROLE_KEY"];

    expect(serviceRoleKey?.scopes.preview).toBeNull();
    expect(serviceRoleKey?.scopes.production).toBe(PRODUCTION_SOURCE);
  });

  it("no contiene ningún valor, sólo nombres de variable y de origen", () => {
    const raw = JSON.stringify(readEnvironmentManifest());

    expect(raw).not.toMatch(
      /eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/,
    );
    expect(raw).not.toMatch(/sb_[a-z]+_/);
  });
});
