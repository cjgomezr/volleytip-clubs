import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Ninguna lectura de `clubs`, `club_sign_in_texts` o `club_social_links` sale
 * del cliente anónimo, del de sesión ni del navegador (#19, RF-7 del PRD de
 * V1): `anon` ya no tiene permiso, así que una lectura así dejaría la pantalla
 * de entrada sin marca.
 */

const REPO_ROOT = path.resolve(__dirname, "../../..");
const SOURCE_ROOT = path.join(REPO_ROOT, "src");
const TABLES = "clubs|club_sign_in_texts|club_social_links";

/** `const CLUBS_TABLE = "clubs"`, que es como casi todos nombran la tabla. */
const TABLE_CONSTANT = new RegExp(
  `const\\s+(\\w+)\\s*(?::[^=]+)?=\\s*["'\`](?:${TABLES})["'\`]`,
  "g",
);
/** `cliente.from(TABLA)`: quién pregunta y por qué tabla. Un cliente recién
 * creado, `createClient(...).from(TABLA)`, no tiene nombre y sale como `)`. */
const TABLE_QUERY = /(\w+|\))\s*\.from\(\s*([\w"'`]+)\s*,?\s*\)/g;
const TABLE_LITERAL = new RegExp(`^["'\`](?:${TABLES})["'\`]$`);
/** La tabla incrustada en el `select` de otra: `clubs(name)`, `clubs!fk(id)`. */
const EMBEDDED_TABLE = new RegExp(
  `["'\`,:\\s](?:${TABLES})(?:!\\w+)?\\([\\w*]`,
);
const CLIENT_COMPONENT = /^\s*["']use client["']/;
/** Los que llevan la llave anónima, con sesión o sin ella. */
const ANON_KEY_CLIENT = /\bcreate(?:Session|Browser|Server)?Client\(/;

type SourceFile = { readonly file: string; readonly source: string };

function readSourceFiles(): readonly SourceFile[] {
  return readdirSync(SOURCE_ROOT, { withFileTypes: true, recursive: true })
    .filter((entry) => entry.isFile() && /\.tsx?$/.test(entry.name))
    .map((entry) => path.join(entry.parentPath, entry.name))
    .map((file) => ({
      file: path.relative(REPO_ROOT, file).split(path.sep).join("/"),
      source: readFileSync(file, "utf8"),
    }));
}

/** El nombre de cada cliente que consulta una de las tres tablas. */
function findQueryingClients(source: string): readonly string[] {
  const tableConstants = new Set(
    [...source.matchAll(TABLE_CONSTANT)].map(([, name]) => name),
  );
  return [...source.matchAll(TABLE_QUERY)].flatMap(([, client, table]) =>
    client !== undefined &&
    table !== undefined &&
    (tableConstants.has(table) || TABLE_LITERAL.test(table))
      ? [client]
      : [],
  );
}

/** Los adaptadores reciben el cliente de servicio como `serviceClient`; el
 * resto lo crea en el mismo archivo. */
function isServiceClient(source: string, client: string): boolean {
  return (
    client === "serviceClient" ||
    source.includes(`const ${client} = createServiceRoleClient(`)
  );
}

function findUnsafeReads({ source }: SourceFile): readonly string[] {
  const clients = findQueryingClients(source);
  const embedsTable = EMBEDDED_TABLE.test(source);
  if (clients.length === 0 && !embedsTable) {
    return [];
  }
  return [
    ...(CLIENT_COMPONENT.test(source) ? ["componente de cliente"] : []),
    ...(embedsTable && ANON_KEY_CLIENT.test(source)
      ? ["la incrusta junto a un cliente con la llave anónima"]
      : []),
    ...clients
      .filter((client) => !isServiceClient(source, client))
      .map((client) => `la lee con ${client}`),
  ];
}

describe("las tablas de la marca se leen sólo en el servidor", () => {
  it("reconoce una lectura con el cliente de sesión y otra desde el navegador", () => {
    const withSession = `const { data } = await session.client
      .from("clubs").select("name");`;
    const inBrowser = `"use client";
      const LINKS_TABLE = "club_social_links";
      supabase.from(LINKS_TABLE).select("url");`;

    expect(findUnsafeReads({ file: "a.ts", source: withSession })).toEqual([
      "la lee con client",
    ]);
    expect(findUnsafeReads({ file: "b.tsx", source: inBrowser })).toEqual([
      "componente de cliente",
      "la lee con supabase",
    ]);
  });

  it("reconoce un cliente anónimo sin nombre y una tabla incrustada", () => {
    const unnamed = `createClient(url, anonKey).from("clubs").select("name");`;
    const embedded = `const anon = createClient(url, anonKey);
      anon.from("members").select("id, clubs(name)");`;

    expect(findUnsafeReads({ file: "a.ts", source: unnamed })).toEqual([
      "la lee con )",
    ]);
    expect(findUnsafeReads({ file: "b.ts", source: embedded })).toEqual([
      "la incrusta junto a un cliente con la llave anónima",
    ]);
  });

  it("encuentra la lectura de la marca, que sí va con la llave de servicio", () => {
    const brandReader = readSourceFiles().find(
      ({ file }) => file === "src/lib/club/supabase-club-brand.ts",
    );

    expect(findQueryingClients(brandReader?.source ?? "")).toEqual(["client"]);
  });

  it("ningún archivo de src/ las lee con otra llave que la de servicio", () => {
    const offenders = readSourceFiles().flatMap((sourceFile) =>
      findUnsafeReads(sourceFile).map(
        (reason) => `${sourceFile.file}: ${reason}`,
      ),
    );

    expect(offenders).toEqual([]);
  });
});
