import { readFileSync } from "node:fs";
import path from "node:path";

const SCHEMA_PATH = path.resolve(
  __dirname,
  "../../supabase/ci/schema-expected.txt",
);
const CLUB_ID_COLUMN = /^columna (\w+)\.club_id /gm;

/** Las tablas que llevan `club_id`, según el esquema que CI comprueba contra
 * las migraciones. Salen de ahí y no de una lista escrita a mano para que una
 * tabla nueva sin sembrar deje un test en rojo. */
export function readClubTables(): readonly string[] {
  const schema = readFileSync(SCHEMA_PATH, "utf8");
  return [...schema.matchAll(CLUB_ID_COLUMN)].flatMap(([, table]) =>
    table === undefined ? [] : [table],
  );
}
