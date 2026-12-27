import { readFileSync } from "node:fs";
import path from "node:path";
import { hasCurrentAgentRules } from "next/dist/server/lib/generate-agent-files";
import { describe, expect, it } from "vitest";

const REPO_ROOT = path.resolve(__dirname, "../..");
const EM_DASH = "\u2014";

/** El texto sin saltos de línea ni marcas de cita: los documentos se envuelven
 * a 80 columnas y una frase partida no se encontraría buscándola entera. */
function readDocument(relativePath: string): string {
  return readFileSync(path.join(REPO_ROOT, relativePath), "utf8")
    .replace(/^\s*> ?/gm, "")
    .replace(/\s+/g, " ");
}

function textBetween(document: string, start: string, end: string): string {
  const startIndex = document.indexOf(start);
  const endIndex = document.indexOf(end, startIndex + start.length);
  if (startIndex === -1 || endIndex === -1) {
    throw new Error(`No se encontró el tramo entre "${start}" y "${end}".`);
  }
  return document.slice(startIndex, endIndex);
}

function readProjectSection(): string {
  return textBetween(readDocument("CLAUDE.md"), "## Project", "## Commands");
}

describe("CLAUDE.md · proyecto", () => {
  it("se titula VolleyTip Clubes", () => {
    const [title] = readFileSync(
      path.join(REPO_ROOT, "CLAUDE.md"),
      "utf8",
    ).split(/\r?\n/);

    expect(title).toBe("# CLAUDE.md: VolleyTip Clubes");
  });

  it("describe el producto: clubes de voleibol en Colombia, uno por ruta", () => {
    const project = readProjectSection();

    expect(project).toContain("VolleyTip Clubes");
    expect(project).toContain("clubes de voleibol en Colombia");
    expect(project).toContain("`/<slug>`");
  });

  it("da como fuentes el brief y la parte de VolleyTip del plan maestro", () => {
    const sources = textBetween(readProjectSection(), "Fuentes:", ". ");

    expect(sources).toContain("`docs/briefs/volleytip-clubes.md`");
    expect(sources).toContain('"Plan maestro: VolleyTip Clubes"');
    expect(sources).toContain("`docs/plan-maestro.md`");
    expect(sources).not.toContain("SRD");
  });

  it("presenta E1 a E38 y el SRD como historial de otro repositorio", () => {
    const project = readProjectSection();

    expect(project).toMatch(/E1 a E38 y el SRD \([^)]*\) son el historial/);
    expect(project).toMatch(/`#NNN`[^.]*otro repositorio/);
    expect(project).toContain("prefijo **V**");
  });

  it("separa las preguntas heredadas de las de VolleyTip", () => {
    const project = readProjectSection();

    expect(project).toMatch(
      /`docs\/preguntas-abiertas\.md`[^.]*épicas heredadas/,
    );
    expect(project).toContain("sección 5 del brief");
  });

  it("nombra Mercado Pago como pasarela y Stripe como código que se retira en V8", () => {
    const project = readProjectSection();

    expect(project).toMatch(/pasarela[^.]*Mercado Pago/);
    expect(project).toMatch(/Stripe[^.]*heredado[^.]*V8/);
    expect(project).not.toContain("+ Stripe");
  });

  // Si falla tras actualizar Next, corre `npm run dev` y commitea el bloque nuevo.
  it("conserva el bloque de Next.js tal como lo escribe `next dev`", () => {
    expect(hasCurrentAgentRules(REPO_ROOT)).toBe(true);
  });

  // El bloque de Next.js lleva rayas y no es nuestro: va al final y se excluye.
  it("no usa la raya larga fuera del bloque de Next.js", () => {
    const ownText = textBetween(
      readDocument("CLAUDE.md"),
      "# CLAUDE.md",
      "<!-- BEGIN:nextjs-agent-rules -->",
    );

    // La regla de estilo nombra el carácter una vez para prohibirlo.
    expect(ownText.replace(`\`${EM_DASH}\``, "")).not.toContain(EM_DASH);
  });
});

describe("documentos de la fábrica · turno nocturno", () => {
  const FACTORY_DOCUMENTS = [
    "README.md",
    "GUIA-DE-LA-FABRICA.md",
    "docs/como-funciona-la-fabrica.md",
  ];

  // Las expresiones con las que estos documentos prometían el horario antes de
  // que se apagara (commit 5980de87).
  const SCHEDULE_PROMISES = [
    /espera el cron/i,
    /cada noche, el workflow procesa/i,
    /o cron nocturno/i,
    /o turno nocturno/i,
    /de noche con el cron/i,
    /avan(ce|za) de noche/i,
    /mientras duermes/i,
    /por horario, o al etiquetar/i,
    /incluido el cron/i,
    /nightly (cron|pool)/i,
    /la fábrica nocturna/i,
    /loop nocturno/i,
    /tarea a la noche/i,
  ];

  describe.each(FACTORY_DOCUMENTS)("%s", (documentPath) => {
    it.each(SCHEDULE_PROMISES)("no promete el horario con %s", (promise) => {
      expect(readDocument(documentPath)).not.toMatch(promise);
    });

    it("no usa la raya larga", () => {
      expect(readDocument(documentPath)).not.toContain(EM_DASH);
    });

    it("dice que corre por la etiqueta o a mano, y que el repositorio es público", () => {
      const document = readDocument(documentPath);

      expect(document).toMatch(
        /`claude-backlog(\.yml)?` corre [^.]*`ready-for-dev`[^.]*a mano/,
      );
      expect(document).toMatch(
        /no corre por horario[^.]*repositorio es público/i,
      );
    });
  });

  it("la guía avisa, junto al disparo manual, de que el worker lee comentarios de cualquiera", () => {
    const manualRun = textBetween(
      readDocument("GUIA-DE-LA-FABRICA.md"),
      "**El disparo manual:**",
      "**Menciones `@claude`:**",
    );

    expect(manualRun).toMatch(/lee los comentarios de los issues `pending`/);
    expect(manualRun).toMatch(/repositorio público[^.]*cualquiera/);
  });
});
