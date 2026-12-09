import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CLUB_TIME_ZONE, TRAINING_SESSIONS } from "@/lib/training-hours";
import {
  type EnvironmentName,
  environmentsFor,
  readEnvironmentManifest,
  secretVariableNames,
} from "../../scripts/lib/entornos-manifest";
import {
  CI_ONLY_SECRET_ENV_VARS,
  PLATFORM_INJECTED_ENV_VARS,
  PRODUCTION_ONLY_ENV_VARS,
  readEnvExampleNames,
} from "../support/env-vars";

const ENTORNOS_DOC_PATH = "docs/entornos.md";
const ROTATION_HEADING = "## Rotación de credenciales";

// Los dos formatos en los que Supabase entrega una clave: el JWT clásico
// (`eyJ<header>.<payload>.<firma>`) y el del formato nuevo, con prefijo
// `sb_publishable_` o `sb_secret_`. Ninguna debe aparecer nunca en este
// documento.
//
// Aquí vivió un tercer patrón, `/service_role/i`, hasta el 8 de septiembre de
// 2026. Se quitó porque no cazaba ninguna credencial: ese texto no aparece
// dentro de una clave de ninguno de los dos formatos. Lo único que cazaba era
// la palabra, que es un nombre de rol de Postgres y sale con toda legitimidad
// en las migraciones y en el código. El precio de tenerlo era que
// `docs/entornos.md` no podía nombrar `SUPABASE_SERVICE_ROLE_KEY`, la variable
// que más importa documentar bien, y hacía falta una lista de excepciones para
// que este archivo y el catálogo de variables pudieran convivir.
const KEY_LOOKING_PATTERNS = [
  /eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/,
  /sb_[a-z]+_/,
];

/** Refs de los dos proyectos de Supabase. Son públicos: viajan en la URL de
 * cada petición del navegador. Lo que nunca se versiona son las claves. */
const PROJECT_REFS = ["aapoiqkngtjqpcyzxakp", "zgnniwdivhhlepytzsms"] as const;

function readEntornosDoc(): string {
  return readFileSync(ENTORNOS_DOC_PATH, "utf-8");
}

describe("docs/entornos.md", () => {
  it("nombra los dos proyectos de Supabase y su región", () => {
    const doc = readEntornosDoc();

    expect(doc).toContain("volleytip-clubs-dev");
    expect(doc).toContain("volleytip-clubs-prod");
    expect(doc).toContain("us-east-1");
  });

  it("declara un ref concreto para cada proyecto, no un pendiente", () => {
    const doc = readEntornosDoc();

    // Un ref sin resolver deja el documento inservible justo cuando alguien lo
    // consulta: al configurar un despliegue o al buscar dónde apuntar.
    for (const ref of PROJECT_REFS) {
      expect(doc).toContain(ref);
    }
    expect(doc).not.toMatch(/\*\*Ref:\*\*\s*pendiente/i);
  });

  it("no contiene ninguna cadena con pinta de clave", () => {
    const doc = readEntornosDoc();

    for (const pattern of KEY_LOOKING_PATTERNS) {
      expect(doc).not.toMatch(pattern);
    }
  });

  // Sin esto, borrar un patrón por accidente dejaría el test de arriba pasando
  // siempre y nadie se enteraría: un documento sin claves y un patrón que ya no
  // busca nada se ven exactamente igual desde fuera.
  it.each([
    [
      "JWT del formato clásico",
      "eyJhbGciOiJIUzI1NiJ9.eyJyb2xlIjoieCJ9.ZmlybWE",
    ],
    ["clave secreta del formato nuevo", "sb_secret_ejemplo"],
    ["clave publicable del formato nuevo", "sb_publishable_ejemplo"],
  ])(
    "reconoce una %s como cadena con pinta de clave",
    (_nombre, credencial) => {
      expect(
        KEY_LOOKING_PATTERNS.some((pattern) => pattern.test(credencial)),
      ).toBe(true);
    },
  );

  it("nombra el plan Hobby de Vercel y su límite de uso no comercial", () => {
    const doc = readEntornosDoc();

    // Hobby prohíbe el uso comercial. E12 cobra cuotas por Stripe, así que
    // quien llegue a ese epic tiene que encontrar la advertencia aquí y no en
    // los términos de servicio de Vercel después de cobrarle a alguien.
    expect(doc).toContain("Hobby");
    expect(doc).toMatch(/no comercial/i);
    expect(doc).toContain("E12");
  });

  // Estas no están en `.env.example` a propósito (ver `env-vars.ts`), así que
  // este documento es el único sitio donde un humano puede enterarse de que
  // existen. Sin este test, borrar su párrafo dejaría la suite en verde.
  it("documenta las variables que inyecta la plataforma y no viven en .env.example", () => {
    const doc = readEntornosDoc();

    for (const name of PLATFORM_INJECTED_ENV_VARS) {
      expect(doc).toContain(name);
    }
  });

  // Mismo caso que las anteriores por el motivo contrario: no están en
  // `.env.example` porque nadie debe poder escribirlas en un `.env`. Este
  // documento es el único sitio donde alguien puede enterarse de que existen y
  // de dónde se pegan.
  it("documenta los secretos que sólo viven en un entorno de CI", () => {
    const doc = readEntornosDoc();

    for (const name of CI_ONLY_SECRET_ENV_VARS) {
      expect(doc).toContain(name);
    }
  });

  it("documenta las variables que sólo viven en producción y no están en .env.example", () => {
    const doc = readEntornosDoc();

    for (const name of PRODUCTION_ONLY_ENV_VARS) {
      expect(doc).toMatch(new RegExp(`^\`${name}\`:`, "m"));
    }
  });

  it("dice qué proveedor de correo se usa y cómo se rota su clave", () => {
    const doc = readEntornosDoc();
    const rotation = doc.slice(doc.indexOf(ROTATION_HEADING));

    expect(doc).toContain("Resend");
    expect(rotation).toContain("`RESEND_API_KEY`");
  });

  it("documenta el entorno de cada variable declarada en .env.example", () => {
    const doc = readEntornosDoc();
    const names = readEnvExampleNames();

    const missing = [...names].filter(
      (name) => !new RegExp(`\\b${name}\\b`).test(doc),
    );

    expect(
      missing,
      `faltan en docs/entornos.md: ${missing.join(", ")}`,
    ).toEqual([]);
  });
});

type RotationRow = readonly [
  variable: string,
  environment: string,
  where: string,
];

/** Filas de la tabla de rotación, sin cabecera ni separador. La tabla es la
 * lista que alguien sigue con la credencial nueva delante, así que se compara
 * entera contra el manifiesto: una fila de más o de menos deja media rotación
 * sin hacer. */
function readRotationRows(): RotationRow[] {
  const doc = readEntornosDoc();
  const start = doc.indexOf(ROTATION_HEADING);
  if (start < 0) {
    throw new Error(`${ENTORNOS_DOC_PATH} no tiene "${ROTATION_HEADING}"`);
  }
  const section =
    doc.slice(start + ROTATION_HEADING.length).split(/^## /m)[0] ?? "";

  return section
    .split("\n")
    .filter((line) => line.trimStart().startsWith("|"))
    .map((line) =>
      line
        .trim()
        .replace(/^\||\|$/g, "")
        .split("|")
        .map((cell) => cell.trim().replace(/^`|`$/g, "")),
    )
    .filter((cells) => cells[0] !== "Variable" && !/^-+$/.test(cells[0] ?? ""))
    .map((cells) => [cells[0] ?? "", cells[1] ?? "", cells[2] ?? ""] as const);
}

function expectedRotationRows(): RotationRow[] {
  const manifest = readEnvironmentManifest();

  return secretVariableNames(manifest).flatMap((variable) =>
    environmentsFor(manifest, variable)
      .filter((environment) => !isPerRunSource(manifest, variable, environment))
      .map(
        (environment) =>
          [
            variable,
            environment,
            manifest.environments[environment]?.where ?? "",
          ] as const,
      ),
  );
}

/** Una llave que la CLI genera en cada corrida no vive en ningún sitio donde
 * rotarla: mandar a alguien a buscarla sería mandarlo a un sitio vacío. */
function isPerRunSource(
  manifest: ReturnType<typeof readEnvironmentManifest>,
  variable: string,
  environment: EnvironmentName,
): boolean {
  const source = manifest.variables[variable]?.scopes[environment];
  return source != null && manifest.sources[source]?.perRun === true;
}

describe("docs/entornos.md · tope de procesos de npm test (issue #23)", () => {
  it("explica TEST_MAX_WORKERS en el catálogo de variables", () => {
    const doc = readEntornosDoc();

    expect(doc).toContain("`TEST_MAX_WORKERS`: opcional en local");
  });
});

describe("rotación de credenciales en docs/entornos.md", () => {
  it("enumera un sitio por cada entorno en el que vive cada variable secreta", () => {
    expect(readRotationRows()).toEqual(expectedRotationRows());
  });
});

const CI_SECTION_HEADING = "### CI escribe en su propio Supabase local";

function readCiSection(): string {
  const doc = readEntornosDoc();
  const start = doc.indexOf(CI_SECTION_HEADING);
  if (start < 0) {
    throw new Error(`${ENTORNOS_DOC_PATH} no tiene "${CI_SECTION_HEADING}"`);
  }
  const body = doc.slice(start + CI_SECTION_HEADING.length);
  return (body.split(/^#{2,3} /m)[0] ?? "").replace(/\s+/g, " ");
}

// Desde el #538 CI no toca volleytip-clubs-dev: `checks` y la visual levantan un
// Supabase local por corrida. Las máquinas siguen contra dev. Un documento que
// dijera lo contrario mandaría a quien depura un rojo de CI a mirar la base
// equivocada.
describe("docs/entornos.md · dónde corre cada cosa (issue #538)", () => {
  it("ya no dice que CI escribe en volleytip-clubs-dev", () => {
    expect(readEntornosDoc()).not.toContain(
      "CI escribe en volleytip-clubs-dev",
    );
  });

  it("dice que CI usa un Supabase local por corrida", () => {
    const section = readCiSection();

    expect(section).toContain("Supabase local");
    expect(section).toContain("por corrida");
  });

  it("dice que las máquinas siguen usando volleytip-clubs-dev con la reserva de socios de prueba", () => {
    const section = readCiSection();

    expect(section).toContain("volleytip-clubs-dev");
    expect(section).toContain("tests/support/test-member-pool.ts");
  });

  it("ninguna ficha de variable dice que en CI apunta a volleytip-clubs-dev", () => {
    const doc = readEntornosDoc().replace(/\s+/g, " ");

    expect(doc).not.toMatch(/En CI, (a|la de) `volleytip-clubs-dev`/);
  });

  it("no dice que las policies de tests/rls sólo hablan con volleytip-clubs-dev en un PR", () => {
    const doc = readEntornosDoc().replace(/\s+/g, " ");

    expect(doc).not.toContain(
      "los de `tests/rls/` hablan con `volleytip-clubs-dev` y el runner no tiene credenciales",
    );
  });

  // #3: el repositorio es público desde que es VolleyTip. Decir que es
  // privado y que no recibe forks deja sin explicar el caso que sí ocurre.
  it("dice que el repositorio es público y que un fork corre checks sin secretos", () => {
    const section = readCiSection();

    expect(section).not.toMatch(/este repositorio es privado/i);
    expect(section).not.toContain("no recibe PRs desde forks");
    expect(section).toMatch(/este repositorio es público/i);
    expect(section).toMatch(/un fork corre `checks` sin secretos/);
  });

  it("la lista de credenciales no manda a CI a volleytip-clubs-dev", () => {
    const doc = readEntornosDoc().replace(/\s+/g, " ");

    expect(doc).not.toContain("En CI:** también sólo de `volleytip-clubs-dev`");
    expect(doc).toMatch(/\*\*En CI:\*\*[^*]*Supabase local/);
  });
});

/** Módulo que fija las horas de entrenamiento. El documento tiene que mandar
 * ahí, o dentro de un año habrá dos verdades y nadie sabrá cuál rige. */
const TRAINING_HOURS_MODULE = "src/lib/training-hours.ts";

function formatClubHour(hour: number): string {
  return `${String(hour).padStart(2, "0")}:00`;
}

describe("docs/entornos.md · disponibilidad y mantenimiento (issue #95)", () => {
  // "NFR-003" y "/api/v1/health" ya salían en otras secciones, así que
  // buscarlos sueltos dejaría pasar el borrado entero de esta. El test se
  // agarra al encabezado, que es lo que responde la pregunta.
  it("dice dónde se consulta la disponibilidad mensual que exige NFR-003", () => {
    const doc = readEntornosDoc();

    expect(doc).toContain("### Dónde se consulta la disponibilidad del mes");
    expect(doc).toContain("NFR-003");
  });

  it("nombra la URL concreta que el monitoreo tiene que vigilar", () => {
    expect(readEntornosDoc()).toContain(
      "https://volleytip-clubs.vercel.app/api/v1/health",
    );
  });

  // "Avisar cuando esté caído" no es una regla: no dice cada cuánto se mira ni
  // qué pasa con un fallo aislado. Sin esos dos números el monitoreo no se
  // puede configurar ni discutir, y quien reciba un aviso no sabrá cuánta
  // caída representa.
  it("fija por escrito cada cuánto se comprueba y qué filtra un fallo aislado", () => {
    const doc = readEntornosDoc();

    expect(doc).toContain("cada 5 minutos");
    expect(doc).toContain("3 reintentos de confirmación");
    // La línea que responde "¿cuánta caída representa este correo?". Sin ella
    // el umbral se puede configurar pero un aviso no se puede juzgar.
    expect(doc).toContain("el aviso sale de inmediato");
  });

  // El histórico no vive en el repositorio: lo acumula el panel del servicio.
  // Sin su nombre y su enlace, "consúltalo en el panel" no lleva a ningún
  // sitio.
  it("nombra el servicio de monitoreo y enlaza su panel", () => {
    const doc = readEntornosDoc();

    expect(doc).toContain("UptimeRobot");
    // La ruta exacta del panel es del proveedor y puede cambiar sin que cambie
    // nada de este proyecto. Lo que el documento debe garantizar es que haya un
    // enlace al que ir, no que siga siendo el mismo path.
    expect(doc).toMatch(/https:\/\/\S*uptimerobot\.com\S*/);
  });

  it("escribe las horas de entrenamiento que la ventana de mantenimiento debe evitar", () => {
    const doc = readEntornosDoc();

    expect(doc).toContain(CLUB_TIME_ZONE);
    for (const session of TRAINING_SESSIONS) {
      const range = `${formatClubHour(session.startHour)}–${formatClubHour(session.endHour)}`;
      expect(doc, `falta el tramo ${range} en docs/entornos.md`).toContain(
        range,
      );
    }
  });

  it("manda al módulo que fija esas horas, para que documento y código no diverjan", () => {
    expect(readEntornosDoc()).toContain(TRAINING_HOURS_MODULE);
  });
});
