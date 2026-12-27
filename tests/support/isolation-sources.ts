import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import ts from "typescript";
import {
  HTTP_METHODS,
  type HttpMethod,
  type IsolationSources,
  type RouteMethod,
} from "./isolation-inventory";

/**
 * Lo que el inventario de aislamiento (#10) tiene que declarar, leído del
 * repositorio: las rutas de la API, las tablas y funciones del esquema que CI
 * comprueba contra las migraciones, y los buckets de Storage.
 *
 * Ante algo que no sabe leer, lanza: pasarlo por alto sería dar por cubierto
 * lo que nadie miró.
 */

const REPO_ROOT = path.resolve(__dirname, "../..");
const API_DIR = "src/app/api/v1";
const SCHEMA_FILE = "supabase/ci/schema-expected.txt";

const ROUTE_FILE = /(?:^|\/)route\.[jt]sx?$/;
const SOURCE_FILE = /\.tsx?$/;
const TEST_FILE = /\.test\.tsx?$/;

/** El único que rellena con un 405 los métodos que no recibe. */
const API_MODULE_FACTORY = "createApiModule";

/** Se llama `_BUCKET` pero es un cajón del limitador de peticiones. */
const NON_STORAGE_CONSTANTS: readonly string[] = ["SHARED_CLIENT_BUCKET"];

function isHttpMethod(name: string): name is HttpMethod {
  return (HTTP_METHODS as readonly string[]).includes(name);
}

function isExported(statement: ts.Statement): boolean {
  return (
    ts.canHaveModifiers(statement) &&
    (ts.getModifiers(statement) ?? []).some(
      ({ kind }) => kind === ts.SyntaxKind.ExportKeyword,
    )
  );
}

/** Los métodos que recibe `createApiModule({ GET: ... })`, o `null` si el
 * valor no es esa llamada o no se puede saber leyéndola. */
function readModuleHandlers(
  initializer: ts.Expression | undefined,
): ReadonlySet<string> | null {
  if (
    initializer === undefined ||
    !ts.isCallExpression(initializer) ||
    initializer.expression.getText() !== API_MODULE_FACTORY
  ) {
    return null;
  }
  const [handlers] = initializer.arguments;
  if (handlers === undefined || !ts.isObjectLiteralExpression(handlers)) {
    return null;
  }
  const names = handlers.properties.map((property) =>
    property.name !== undefined && ts.isIdentifier(property.name)
      ? property.name.text
      : null,
  );
  return names.includes(null)
    ? null
    : new Set(names.filter((name) => name !== null));
}

type ExportedName = { readonly name: string; readonly isImplemented: boolean };

function readDeclaredNames({
  name,
  initializer,
}: ts.VariableDeclaration): readonly ExportedName[] {
  if (ts.isIdentifier(name)) {
    return [{ name: name.text, isImplemented: true }];
  }
  const handlers = readModuleHandlers(initializer);
  return name.elements.flatMap((element) => {
    if (ts.isOmittedExpression(element)) return [];
    const handlerName = (element.propertyName ?? element.name).getText();
    const isImplemented = handlers === null || handlers.has(handlerName);
    return [{ name: element.name.getText(), isImplemented }];
  });
}

function readExportedNames(statement: ts.Statement): readonly ExportedName[] {
  if (ts.isExportDeclaration(statement)) {
    if (statement.isTypeOnly) return [];
    if (
      statement.exportClause === undefined ||
      !ts.isNamedExports(statement.exportClause)
    ) {
      throw new Error(
        "Un route.ts con `export *` no deja saber qué métodos exporta: nómbralos.",
      );
    }
    return statement.exportClause.elements.map(({ name }) => ({
      name: name.text,
      isImplemented: true,
    }));
  }
  if (!isExported(statement)) return [];
  if (ts.isVariableStatement(statement)) {
    return statement.declarationList.declarations.flatMap(readDeclaredNames);
  }
  return ts.isFunctionDeclaration(statement) && statement.name !== undefined
    ? [{ name: statement.name.text, isImplemented: true }]
    : [];
}

/** Los métodos HTTP que exporta el código de un `route.ts`. */
export function parseRouteMethods(source: string): readonly RouteMethod[] {
  const file = ts.createSourceFile(
    "route.tsx",
    source,
    ts.ScriptTarget.Latest,
    true,
  );
  return file.statements
    .flatMap(readExportedNames)
    .flatMap(({ name, isImplemented }) =>
      isHttpMethod(name) ? [{ method: name, isImplemented }] : [],
    );
}

function captureAll(text: string, pattern: RegExp): readonly string[] {
  return [...text.matchAll(pattern)].flatMap(([, captured]) =>
    captured === undefined ? [] : [captured],
  );
}

/** Una vista deja columnas en `schema-expected.txt` pero ninguna línea
 * `tabla`, y por defecto se salta la RLS de las tablas que lee. Las vistas
 * materializadas no dejan ni columnas: el esquema esperado no las describe. */
function assertOnlyTables(schema: string, tables: readonly string[]): void {
  const relations = new Set(captureAll(schema, /^columna ([^.\s]+)\./gm));
  const unknown = [...relations].filter((name) => !tables.includes(name));
  if (unknown.length > 0) {
    throw new Error(
      `El esquema tiene relaciones que no son tablas (¿vistas?) y el inventario no sabe declararlas: ${unknown.join(", ")}`,
    );
  }
}

/** Las tablas y las funciones de `schema-expected.txt`. Una función se llama
 * por su nombre; si hay varias con el mismo, por su firma, para que una
 * sobrecarga nueva no se esconda detrás de la que ya estaba declarada. */
export function parseSchemaObjects(
  schema: string,
): Pick<IsolationSources, "tables" | "functions"> {
  const signatures = captureAll(schema, /^funcion (.+?)\r?$/gm);
  const nameOf = (signature: string): string => signature.replace(/\(.*$/, "");
  const names = signatures.map(nameOf);
  const tables = captureAll(schema, /^tabla (\S+)/gm);
  assertOnlyTables(schema, tables);
  return {
    tables,
    functions: signatures.map((signature) => {
      const name = nameOf(signature);
      const isOverloaded = names.indexOf(name) !== names.lastIndexOf(name);
      return isOverloaded ? signature : name;
    }),
  };
}

const BUCKET_INSERT = /insert\s+into\s+"?storage"?\s*\.\s*"?buckets"?/i;

/** Los buckets que crea una migración: el primer valor de cada fila que
 * inserta en `storage.buckets`. */
export function parseBucketMigration(migration: string): readonly string[] {
  const statements = migration.replace(/--.*$/gm, "").split(";");
  return statements
    .filter((statement) => BUCKET_INSERT.test(statement))
    .flatMap((statement) => {
      const buckets = captureAll(statement, /\(\s*'([^']+)'\s*,/g);
      if (buckets.length === 0) {
        throw new Error(
          `No sé qué bucket crea este insert en storage.buckets: ${statement.trim()}`,
        );
      }
      return buckets;
    });
}

const BUCKET_COLUMNS = /\(\s*id\s*,\s*name\s*,\s*public\b/i;
const BUCKET_CHANGE =
  /(?:update|delete\s+from)\s+"?storage"?\s*\.\s*"?buckets"?/i;

export type MigrationBucket = {
  readonly bucket: string;
  readonly isPublic: boolean;
};

/** Los buckets que crea una migración y si cada uno es público. Lee sólo la
 * forma que usan las migraciones del repositorio (`id, name, public, ...`). */
export function parseBucketVisibility(
  migration: string,
): readonly MigrationBucket[] {
  const statements = migration.replace(/--.*$/gm, "").split(";");
  return statements.flatMap((statement) => {
    if (BUCKET_CHANGE.test(statement)) {
      throw new Error(
        `No sé qué visibilidad deja este cambio en storage.buckets: ${statement.trim()}`,
      );
    }
    if (!BUCKET_INSERT.test(statement)) return [];
    const rows = [
      ...statement.matchAll(
        /\(\s*'([^']+)'\s*,\s*'[^']+'\s*,\s*(true|false)\b/gi,
      ),
    ].flatMap(([, bucket, isPublic]) =>
      bucket === undefined || isPublic === undefined
        ? []
        : [{ bucket, isPublic: isPublic.toLowerCase() === "true" }],
    );
    const isReadable =
      BUCKET_COLUMNS.test(statement) &&
      rows.length === parseBucketMigration(`${statement};`).length;
    if (!isReadable) {
      throw new Error(
        `No sé si es público el bucket de este insert en storage.buckets: ${statement.trim()}`,
      );
    }
    return rows;
  });
}

/** Los buckets que nombran las constantes `*_BUCKET` de un archivo. */
export function parseBucketConstants(source: string): readonly string[] {
  return [
    ...source.matchAll(/\b(\w*_BUCKET)(?:\s*:\s*\w+)?\s*=\s*"([^"]+)"/g),
  ].flatMap(([, constant, bucket]) =>
    constant === undefined ||
    bucket === undefined ||
    NON_STORAGE_CONSTANTS.includes(constant)
      ? []
      : [bucket],
  );
}

/** Los archivos de una carpeta del repositorio y de las que cuelgan de ella,
 * relativos a esa carpeta y con `/` también en Windows. */
function listFiles(directory: string): readonly string[] {
  return readdirSync(path.join(REPO_ROOT, directory), {
    recursive: true,
    encoding: "utf8",
  }).map((file) => file.replaceAll("\\", "/"));
}

function readRepoFile(file: string): string {
  return readFileSync(path.join(REPO_ROOT, file), "utf8");
}

function readRoutes(): IsolationSources["routes"] {
  return Object.fromEntries(
    listFiles(API_DIR)
      .filter((file) => ROUTE_FILE.test(file))
      .map((file) => [
        path.posix.dirname(file),
        parseRouteMethods(readRepoFile(`${API_DIR}/${file}`)),
      ]),
  );
}

const MIGRATIONS_DIR = "supabase/migrations";

function readMigrations(): readonly string[] {
  return listFiles(MIGRATIONS_DIR)
    .filter((file) => file.endsWith(".sql"))
    .sort()
    .map((file) => readRepoFile(`${MIGRATIONS_DIR}/${file}`));
}

/** Los buckets de las migraciones, cada uno con la visibilidad que le deja la
 * última que lo nombra. */
export function readMigrationBuckets(): readonly MigrationBucket[] {
  const visibility = new Map(
    readMigrations()
      .flatMap(parseBucketVisibility)
      .map(({ bucket, isPublic }) => [bucket, isPublic]),
  );
  return [...visibility]
    .map(([bucket, isPublic]) => ({ bucket, isPublic }))
    .sort((left, right) => left.bucket.localeCompare(right.bucket));
}

function readBuckets(): readonly string[] {
  const fromMigrations = readMigrations().flatMap(parseBucketMigration);
  const fromConstants = listFiles("src")
    .filter((file) => SOURCE_FILE.test(file))
    .flatMap((file) => parseBucketConstants(readRepoFile(`src/${file}`)));
  return [...new Set([...fromMigrations, ...fromConstants])].sort();
}

/** Lo que existe hoy en el repositorio. */
export function readIsolationSources(): IsolationSources {
  return {
    ...parseSchemaObjects(readRepoFile(SCHEMA_FILE)),
    routes: readRoutes(),
    buckets: readBuckets(),
    testFiles: new Set(
      listFiles("tests")
        .filter((file) => TEST_FILE.test(file))
        .map((file) => `tests/${file}`),
    ),
  };
}
