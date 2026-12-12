/**
 * El inventario de la suite de aislamiento (#10): qué rutas, tablas, buckets y
 * funciones existen y quién demuestra que ninguna deja ver otro club.
 *
 * Aquí viven los tipos y la comparación, que es pura. Lo que existe lo lee
 * `isolation-sources.ts`; lo declarado está en `tests/isolation/inventory/`.
 */

const API_PREFIX = "/api/v1";
const INVENTORY_DIR = "tests/isolation/inventory";
const DATABASE_INVENTORY_FILE = `${INVENTORY_DIR}/database.ts`;

/** Lo que Vitest enseña junto a la lista cuando el inventario no cuadra. */
export const INVENTORY_HELP = [
  "El inventario de aislamiento no coincide con lo que existe.",
  `Declara cada cosa en ${INVENTORY_DIR}/ con coveredBy(test), exempt(motivo) o pending(issue).`,
  `Un dominio nuevo es un archivo nuevo que se añade a ${INVENTORY_DIR}/index.ts.`,
  "Reglas del proyecto: .claude/skills/nextjs-supabase-practices/SKILL.md",
].join("\n");

export const HTTP_METHODS = [
  "GET",
  "HEAD",
  "POST",
  "PUT",
  "PATCH",
  "DELETE",
  "OPTIONS",
] as const;
export type HttpMethod = (typeof HTTP_METHODS)[number];

export type InventoryEntry =
  | { readonly state: "cubierta"; readonly testFile: string }
  | { readonly state: "exenta"; readonly reason: string }
  | { readonly state: "pendiente"; readonly issue: number };

type MethodEntries = Readonly<Partial<Record<HttpMethod, InventoryEntry>>>;
type NamedEntries = Readonly<Record<string, InventoryEntry>>;

/** Las rutas de una carpeta de `src/app/api/v1`, sin ese prefijo. El tipo no
 * deja declarar en el archivo de un dominio la ruta de otro. */
export type DomainRoutes<Domain extends string> = {
  readonly [Route in Domain | `${Domain}/${string}`]?: MethodEntries;
};

export type IsolationInventory = {
  readonly routes: Readonly<Record<string, MethodEntries>>;
  readonly tables: NamedEntries;
  readonly buckets: NamedEntries;
  readonly functions: NamedEntries;
  /** Tablas con filas que no son de ningún club, y por qué. La exención es de
   * esas filas: la tabla lleva además su propia entrada. */
  readonly sharedRows: Readonly<Record<string, string>>;
};

export type RouteMethod = {
  readonly method: HttpMethod;
  /** `false` si `createApiModule` lo rellena con un 405. */
  readonly isImplemented: boolean;
};

export type IsolationSources = {
  readonly routes: Readonly<Record<string, readonly RouteMethod[]>>;
  readonly tables: readonly string[];
  readonly buckets: readonly string[];
  readonly functions: readonly string[];
  /** Rutas desde la raíz del repositorio, con `/`. */
  readonly testFiles: ReadonlySet<string>;
};

/** Un test la ataca. `testFile` va desde la raíz del repositorio. */
export function coveredBy(testFile: string): InventoryEntry {
  return { state: "cubierta", testFile };
}

/** No hay nada que atacar, y el motivo cabe en una línea. */
export function exempt(reason: string): InventoryEntry {
  return { state: "exenta", reason };
}

/** La va a cubrir el ticket `issue`. */
export function pending(issue: number): InventoryEntry {
  return { state: "pendiente", issue };
}

const NOT_ALLOWED_REASON = "Responde 405: la ruta no implementa este método";

/** Los métodos que la ruta exporta sólo para responder 405. La comparación
 * falla si uno de ellos pasa a tener handler. */
export function notAllowed(...methods: readonly HttpMethod[]): MethodEntries {
  return Object.fromEntries(
    methods.map((method) => [method, exempt(NOT_ALLOWED_REASON)]),
  );
}

function describeInvalidReason(reason: string): string | null {
  return reason.trim() === "" || reason.includes("\n")
    ? "necesita un motivo de una línea"
    : null;
}

function describeInvalidEntry(
  entry: InventoryEntry,
  testFiles: ReadonlySet<string>,
): string | null {
  switch (entry.state) {
    case "cubierta":
      return testFiles.has(entry.testFile)
        ? null
        : `está cubierta por ${entry.testFile}, que no existe`;
    case "exenta":
      return describeInvalidReason(entry.reason);
    case "pendiente":
      return Number.isInteger(entry.issue) && entry.issue > 0
        ? null
        : "está pendiente sin el número de su issue";
  }
}

type NamedComparison = {
  readonly existing: readonly string[];
  readonly declared: NamedEntries;
  readonly inventoryFile: string;
  readonly testFiles: ReadonlySet<string>;
  readonly describe: (name: string) => string;
};

/** Lo que falta por declarar, lo declarado que ya no existe y las entradas
 * mal escritas, en ese orden. */
function compareNames({
  existing,
  declared,
  inventoryFile,
  testFiles,
  describe,
}: NamedComparison): readonly string[] {
  const undeclared = existing
    .filter((name) => !Object.hasOwn(declared, name))
    .map((name) => `${describe(name)}: sin declarar en ${inventoryFile}`);
  const invalid = Object.entries(declared).flatMap(([name, entry]) => {
    const problem = existing.includes(name)
      ? describeInvalidEntry(entry, testFiles)
      : `ya no existe; quítala de ${inventoryFile}`;
    return problem === null ? [] : [`${describe(name)}: ${problem}`];
  });
  return [...undeclared, ...invalid];
}

/** `news/[id]/pin` se declara en `news.ts`. */
function routeInventoryFile(route: string): string {
  return `${INVENTORY_DIR}/${route.split("/")[0]}.ts`;
}

function findStaleNotAllowed(
  route: string,
  methods: readonly RouteMethod[],
  declared: MethodEntries,
): readonly string[] {
  return methods.flatMap(({ method, isImplemented }) => {
    const entry = declared[method];
    const isDeclaredNotAllowed =
      entry?.state === "exenta" && entry.reason === NOT_ALLOWED_REASON;
    return isImplemented && isDeclaredNotAllowed
      ? [
          `${method} ${API_PREFIX}/${route}: está exento por responder 405, pero ya tiene handler; decláralo en ${routeInventoryFile(route)}`,
        ]
      : [];
  });
}

function findRouteProblems(
  sources: IsolationSources,
  inventory: IsolationInventory,
): readonly string[] {
  const undeclared = Object.keys(sources.routes)
    .filter((route) => !Object.hasOwn(inventory.routes, route))
    .map(
      (route) =>
        `ruta ${API_PREFIX}/${route}: sin declarar en ${routeInventoryFile(route)}`,
    );
  const declared = Object.entries(inventory.routes).flatMap(
    ([route, entries]) => {
      const methods = sources.routes[route];
      if (methods === undefined) {
        return [
          `ruta ${API_PREFIX}/${route}: ya no existe; quítala de ${routeInventoryFile(route)}`,
        ];
      }
      return [
        ...compareNames({
          existing: methods.map(({ method }) => method),
          declared: entries,
          inventoryFile: routeInventoryFile(route),
          testFiles: sources.testFiles,
          describe: (method) => `${method} ${API_PREFIX}/${route}`,
        }),
        ...findStaleNotAllowed(route, methods, entries),
      ];
    },
  );
  return [...undeclared, ...declared];
}

function findSharedRowsProblems(
  sources: IsolationSources,
  inventory: IsolationInventory,
): readonly string[] {
  return Object.entries(inventory.sharedRows).flatMap(([table, reason]) => {
    const problem = sources.tables.includes(table)
      ? describeInvalidReason(reason)
      : `la tabla ya no existe; quítala de ${DATABASE_INVENTORY_FILE}`;
    return problem === null
      ? []
      : [`filas compartidas de ${table}: ${problem}`];
  });
}

/** Una línea por cada cosa que no cuadra; vacío si el inventario está al día. */
export function findInventoryProblems(
  sources: IsolationSources,
  inventory: IsolationInventory,
): readonly string[] {
  const databaseKinds = [
    ["tabla", sources.tables, inventory.tables],
    ["bucket", sources.buckets, inventory.buckets],
    ["función", sources.functions, inventory.functions],
  ] as const;
  return [
    ...findRouteProblems(sources, inventory),
    ...databaseKinds.flatMap(([kind, existing, declared]) =>
      compareNames({
        existing,
        declared,
        inventoryFile: DATABASE_INVENTORY_FILE,
        testFiles: sources.testFiles,
        describe: (name) => `${kind} ${name}`,
      }),
    ),
    ...findSharedRowsProblems(sources, inventory),
  ];
}
