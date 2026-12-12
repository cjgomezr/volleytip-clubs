import { readFileSync } from "node:fs";
import path from "node:path";

/**
 * Las tablas y funciones de `supabase/ci/schema-expected.txt`, el esquema que
 * CI comprueba contra las migraciones. La suite de aislamiento (#17) saca de
 * aquí a qué atacar, para que una tabla o una función nueva entre sola.
 */

const SCHEMA_PATH = path.resolve(
  __dirname,
  "../../supabase/ci/schema-expected.txt",
);
export const CLUB_ID_COLUMN = "club_id";

export type SchemaTable = {
  readonly name: string;
  readonly columns: readonly string[];
  readonly primaryKey: readonly string[];
  readonly hasPolicies: boolean;
};

type SchemaArgument = { readonly name: string; readonly type: string };

export type SchemaFunction = {
  readonly name: string;
  readonly args: readonly SchemaArgument[];
  /** La llama un disparador: PostgREST no la publica. */
  readonly isTrigger: boolean;
};

export type ExpectedSchema = {
  readonly tables: readonly SchemaTable[];
  readonly functions: readonly SchemaFunction[];
};

function firstGroups(schema: string, pattern: RegExp): readonly string[] {
  return [...schema.matchAll(pattern)].map(([, group = ""]) => group);
}

function parseTable(schema: string, name: string): SchemaTable {
  const [primaryKey] = firstGroups(
    schema,
    new RegExp(`^restriccion ${name}\\.\\w+ PRIMARY KEY \\((.+)\\)`, "gm"),
  );
  if (primaryKey === undefined) {
    throw new Error(`La tabla ${name} no tiene clave primaria en el esquema.`);
  }
  return {
    name,
    columns: firstGroups(
      schema,
      new RegExp(`^columna ${name}\\.(\\w+) `, "gm"),
    ),
    primaryKey: primaryKey.split(", "),
    hasPolicies: new RegExp(`^policy ${name}\\.`, "m").test(schema),
  };
}

function parseArguments(signature: string): readonly SchemaArgument[] {
  if (signature === "") {
    return [];
  }
  return signature.split(", ").map((argument) => {
    const [name = "", ...type] = argument.split(" ");
    return { name, type: type.join(" ") };
  });
}

export function parseExpectedSchema(schema: string): ExpectedSchema {
  const triggerFunctions = new Set(
    firstGroups(schema, /^trigger .* EXECUTE FUNCTION (\w+)\(/gm),
  );
  return {
    tables: firstGroups(schema, /^tabla (\w+) /gm).map((name) =>
      parseTable(schema, name),
    ),
    functions: [...schema.matchAll(/^funcion (\w+)\((.*)\)/gm)].map(
      ([, name = "", signature = ""]) => ({
        name,
        args: parseArguments(signature),
        isTrigger: triggerFunctions.has(name),
      }),
    ),
  };
}

export function readExpectedSchema(): ExpectedSchema {
  return parseExpectedSchema(readFileSync(SCHEMA_PATH, "utf8"));
}

/** Las tablas que la suite no sabría atacar: no llevan `club_id` y nadie les
 * ha escrito un caso propio. */
export function tablesWithoutCase(
  tables: readonly SchemaTable[],
  tablesWithOwnCase: readonly string[],
): readonly string[] {
  return tables
    .filter(
      ({ name, columns }) =>
        !columns.includes(CLUB_ID_COLUMN) && !tablesWithOwnCase.includes(name),
    )
    .map(({ name }) => name);
}
