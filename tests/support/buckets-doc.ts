import { readFileSync } from "node:fs";
import path from "node:path";

/** La tabla de buckets de `docs/entornos.md` (#18), leída para compararla con
 * las migraciones y con la base. */

const DOC_PATH = path.resolve(__dirname, "../../docs/entornos.md");
const BUCKETS_HEADING = "## Buckets de Storage";
const NEXT_HEADING = /^## /m;

export type DocumentedBucket = {
  readonly bucket: string;
  readonly isPublic: boolean;
  /** El archivo que lo crea: una migración o, si es de los tests, su arnés. */
  readonly createdBy: string;
  readonly reason: string;
};

function parseVisibility(bucket: string, visibility: string): boolean {
  if (visibility !== "público" && visibility !== "privado") {
    throw new Error(
      `La visibilidad de ${bucket} es "${visibility}": sólo vale público o privado`,
    );
  }
  return visibility === "público";
}

function unquote(cell: string): string {
  return cell.replace(/^`|`$/g, "");
}

/** Las filas de la tabla: las que empiezan por un nombre entre comillas
 * invertidas. */
export function parseBucketTable(doc: string): readonly DocumentedBucket[] {
  const start = doc.indexOf(BUCKETS_HEADING);
  if (start === -1) {
    throw new Error(
      `docs/entornos.md no tiene la sección "${BUCKETS_HEADING}"`,
    );
  }
  const [section = ""] = doc
    .slice(start + BUCKETS_HEADING.length)
    .split(NEXT_HEADING);
  return section
    .split(/\r?\n/)
    .filter((line) => line.startsWith("| `"))
    .map((line) => {
      const [bucket = "", visibility = "", createdBy = "", reason = ""] = line
        .split("|")
        .slice(1, -1)
        .map((cell) => cell.trim());
      const name = unquote(bucket);
      return {
        bucket: name,
        isPublic: parseVisibility(name, visibility),
        createdBy: unquote(createdBy),
        reason,
      };
    });
}

export function readDocumentedBuckets(): readonly DocumentedBucket[] {
  return parseBucketTable(readFileSync(DOC_PATH, "utf8"));
}
