// @vitest-environment node
import { describe, expect, it } from "vitest";
import { isolationInventory } from "../../isolation/inventory";
import {
  INVENTORY_HELP,
  type IsolationInventory,
  type IsolationSources,
  coveredBy,
  exempt,
  findInventoryProblems,
  notAllowed,
  pending,
} from "../../support/isolation-inventory";
import {
  parseBucketConstants,
  parseBucketMigration,
  parseRouteMethods,
  parseSchemaObjects,
  readIsolationSources,
} from "../../support/isolation-sources";

const TEST_FILE = "tests/isolation/groups.isolation.test.ts";
const DATABASE_FILE = "tests/isolation/inventory/database.ts";

/** Un código y una base de mentira, con una cosa de cada. */
function fakeSources(
  overrides: Partial<IsolationSources> = {},
): IsolationSources {
  return {
    routes: { groups: [{ method: "GET", isImplemented: true }] },
    tables: ["groups"],
    buckets: ["club-logos"],
    functions: ["club_places"],
    testFiles: new Set([TEST_FILE]),
    ...overrides,
  };
}

/** El inventario que declara justo lo que hay en `fakeSources`. */
function fakeInventory(
  overrides: Partial<IsolationInventory> = {},
): IsolationInventory {
  return {
    routes: { groups: { GET: pending(12) } },
    tables: { groups: pending(17) },
    buckets: { "club-logos": pending(18) },
    functions: { club_places: pending(17) },
    sharedRows: {},
    ...overrides,
  };
}

describe("inventario · rutas", () => {
  it("no encuentra nada que decir cuando todo está declarado", () => {
    expect(findInventoryProblems(fakeSources(), fakeInventory())).toEqual([]);
  });

  it("nombra la ruta sin declarar y el archivo donde declararla", () => {
    const sources = fakeSources({
      routes: {
        groups: [{ method: "GET", isImplemented: true }],
        "news/[id]/pin": [{ method: "PUT", isImplemented: true }],
      },
    });

    const problems = findInventoryProblems(sources, fakeInventory());

    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain("/api/v1/news/[id]/pin");
    expect(problems[0]).toContain("tests/isolation/inventory/news.ts");
  });

  it("falla con una ruta declarada que ya no existe", () => {
    const inventory = fakeInventory({
      routes: {
        groups: { GET: pending(12) },
        "groups/old": { GET: pending(12) },
      },
    });

    const problems = findInventoryProblems(fakeSources(), inventory);

    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain("/api/v1/groups/old");
    expect(problems[0]).toContain("ya no existe");
  });

  it("falla con un método exportado que el inventario no nombra", () => {
    const sources = fakeSources({
      routes: {
        groups: [
          { method: "GET", isImplemented: true },
          { method: "DELETE", isImplemented: false },
        ],
      },
    });

    const problems = findInventoryProblems(sources, fakeInventory());

    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain("DELETE /api/v1/groups");
    expect(problems[0]).toContain("tests/isolation/inventory/groups.ts");
  });

  it("falla con un método declarado que la ruta ya no exporta", () => {
    const inventory = fakeInventory({
      routes: { groups: { GET: pending(12), POST: pending(12) } },
    });

    const problems = findInventoryProblems(fakeSources(), inventory);

    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain("POST /api/v1/groups");
    expect(problems[0]).toContain("ya no existe");
  });

  it("falla cuando un método exento por responder 405 pasa a tener handler", () => {
    const sources = fakeSources({
      routes: {
        groups: [
          { method: "GET", isImplemented: true },
          { method: "PUT", isImplemented: true },
        ],
      },
    });
    const inventory = fakeInventory({
      routes: { groups: { GET: pending(12), ...notAllowed("PUT") } },
    });

    const problems = findInventoryProblems(sources, inventory);

    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain("PUT /api/v1/groups");
    expect(problems[0]).toContain("405");
  });
});

describe("inventario · métodos que exporta un route.ts", () => {
  it("separa los métodos con handler de los que createApiModule rellena", () => {
    const source = `
      export const dynamic = "force-dynamic";
      export const { GET, POST, PUT } = createApiModule({ GET: getGroups, POST });
    `;

    expect(parseRouteMethods(source)).toEqual([
      { method: "GET", isImplemented: true },
      { method: "POST", isImplemented: true },
      { method: "PUT", isImplemented: false },
    ]);
  });

  it("lee funciones, constantes y reexportaciones", () => {
    const source = `
      export async function GET(): Promise<Response> { return respond(); }
      export const POST = createCycleRoute<Cycle>({ run });
      const remove = createCycleRoute<Cycle>({ run });
      export { remove as DELETE };
      export type PATCH = string;
      function PUT() {}
    `;

    expect(parseRouteMethods(source)).toEqual([
      { method: "GET", isImplemented: true },
      { method: "POST", isImplemented: true },
      { method: "DELETE", isImplemented: true },
    ]);
  });

  it("da por implementado lo que no sabe si responde 405", () => {
    const source = `
      export const { GET } = createApiModule({ ...handlers });
      export const { POST } = createNotFoundModule();
    `;

    expect(parseRouteMethods(source)).toEqual([
      { method: "GET", isImplemented: true },
      { method: "POST", isImplemented: true },
    ]);
  });

  it("busca por su nombre original el handler de un método renombrado", () => {
    const source = `export const { GET: POST } = createApiModule({ GET: read });`;

    expect(parseRouteMethods(source)).toEqual([
      { method: "POST", isImplemented: true },
    ]);
  });

  it("se niega a leer un export * en vez de pasarlo por alto", () => {
    expect(() => parseRouteMethods(`export * from "./handlers";`)).toThrow(
      /export \*/,
    );
  });
});

describe("inventario · base", () => {
  it.each([
    ["tabla", { tables: ["groups", "invoices"] }, "invoices"],
    ["bucket", { buckets: ["club-logos", "invoice-files"] }, "invoice-files"],
    ["función", { functions: ["club_places", "pay_invoice"] }, "pay_invoice"],
  ])("nombra la %s sin declarar", (kind, overrides, name) => {
    const problems = findInventoryProblems(
      fakeSources(overrides),
      fakeInventory(),
    );

    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain(`${kind} ${name}`);
    expect(problems[0]).toContain(DATABASE_FILE);
  });

  it.each([
    ["tabla", { tables: [] }, "groups"],
    ["bucket", { buckets: [] }, "club-logos"],
    ["función", { functions: [] }, "club_places"],
  ])("falla con una %s declarada que ya no existe", (kind, overrides, name) => {
    const problems = findInventoryProblems(
      fakeSources(overrides),
      fakeInventory(),
    );

    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain(`${kind} ${name}`);
    expect(problems[0]).toContain("ya no existe");
  });

  it("falla con filas compartidas de una tabla que ya no existe o sin motivo", () => {
    const inventory = fakeInventory({
      sharedRows: { groups: " ", old_library: "No es de ningún club" },
    });

    const problems = findInventoryProblems(fakeSources(), inventory);

    expect(problems).toHaveLength(2);
    expect(problems[0]).toContain("groups");
    expect(problems[0]).toContain("motivo");
    expect(problems[1]).toContain("old_library");
    expect(problems[1]).toContain("ya no existe");
  });

  it("lee las tablas y las funciones del esquema esperado", () => {
    const schema = [
      "columna groups.name tipo=text null=NO default=-",
      "funcion club_places(p_club_id uuid)",
      "funcion health_probe()",
      "grant groups anon SELECT",
      "tabla groups rls=t",
    ].join("\n");

    expect(parseSchemaObjects(schema)).toEqual({
      tables: ["groups"],
      functions: ["club_places", "health_probe"],
    });
  });

  it("se niega a seguir con una vista, que tiene columnas pero no es tabla", () => {
    const schema = [
      "columna groups.name tipo=text null=NO default=-",
      "columna member_emails.email tipo=text null=YES default=-",
      "tabla groups rls=t",
    ].join("\n");

    expect(() => parseSchemaObjects(schema)).toThrow(/member_emails/);
  });

  it("distingue por su firma dos funciones con el mismo nombre", () => {
    const schema = [
      "funcion club_places(p_club_id uuid)",
      "funcion club_places(p_club_id uuid, p_limit integer)",
    ].join("\n");

    expect(parseSchemaObjects(schema).functions).toEqual([
      "club_places(p_club_id uuid)",
      "club_places(p_club_id uuid, p_limit integer)",
    ]);
  });

  it("lee los buckets de una migración, también varios en un insert", () => {
    const migration = `
      -- insert into storage.buckets (id, name) values ('comentado', 'comentado');
      insert into storage.buckets (id, name, public, allowed_mime_types)
      values
        ('covers', 'covers', false, array['image/png']),
        ('logos', 'logos', true, array['image/webp'])
      on conflict (id) do nothing;
      insert into public.notes (id) values ('ajeno');
    `;

    expect(parseBucketMigration(migration)).toEqual(["covers", "logos"]);
  });

  it("lee un insert con el nombre de la tabla entre comillas", () => {
    const migration = `insert into "storage"."buckets" (id, name) values ('covers', 'covers');`;

    expect(parseBucketMigration(migration)).toEqual(["covers"]);
  });

  it("se niega a seguir con un insert de bucket que no sabe leer", () => {
    const migration = `insert into storage.buckets (id, name) select id, id from nuevos;`;

    expect(() => parseBucketMigration(migration)).toThrow(/storage\.buckets/);
  });

  it("lee los buckets de las constantes y descarta la que no es de Storage", () => {
    const source = `
      const COVERS_BUCKET = "event-covers";
      const LOGO_BUCKET: string = "club-logos";
      export const SHARED_CLIENT_BUCKET = "(sin ip)";
    `;

    expect(parseBucketConstants(source)).toEqual([
      "event-covers",
      "club-logos",
    ]);
  });
});

describe("inventario · estados", () => {
  it("acepta una entrada cubierta cuyo archivo de test existe", () => {
    const inventory = fakeInventory({
      tables: { groups: coveredBy(TEST_FILE) },
    });

    expect(findInventoryProblems(fakeSources(), inventory)).toEqual([]);
  });

  it("falla con una entrada cubierta cuyo archivo de test no existe", () => {
    const inventory = fakeInventory({
      routes: {
        groups: { GET: coveredBy("tests/isolation/gone.isolation.test.ts") },
      },
    });

    const problems = findInventoryProblems(fakeSources(), inventory);

    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain("GET /api/v1/groups");
    expect(problems[0]).toContain("tests/isolation/gone.isolation.test.ts");
  });

  it.each([
    ["vacío", ""],
    ["en blanco", "  "],
    ["de dos líneas", "No es\nde ningún club"],
  ])("falla con una exención con motivo %s", (_case, reason) => {
    const inventory = fakeInventory({ tables: { groups: exempt(reason) } });

    const problems = findInventoryProblems(fakeSources(), inventory);

    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain("tabla groups");
    expect(problems[0]).toContain("motivo");
  });

  it.each([0, -3, 1.5, Number.NaN])(
    "falla con una entrada pendiente del issue %s",
    (issue) => {
      const inventory = fakeInventory({
        buckets: { "club-logos": pending(issue) },
      });

      const problems = findInventoryProblems(fakeSources(), inventory);

      expect(problems).toHaveLength(1);
      expect(problems[0]).toContain("bucket club-logos");
      expect(problems[0]).toContain("issue");
    },
  );
});

describe("inventario · el del repositorio", () => {
  it("declara cada ruta, tabla, bucket y función que existe, y nada más", () => {
    expect(
      findInventoryProblems(readIsolationSources(), isolationInventory),
      INVENTORY_HELP,
    ).toEqual([]);
  });

  // Si un lector deja de encontrar lo suyo, el test de arriba podría pasar en
  // vacío al lado de un inventario igual de vacío.
  it("lee del disco todos los tipos de objeto", () => {
    const sources = readIsolationSources();

    expect(Object.keys(sources.routes)).toContain("groups/[id]");
    expect(sources.tables).toContain("members");
    expect(sources.functions).toContain("health_probe");
    expect(sources.buckets).toContain("member-photos");
    expect(sources.testFiles).toContain(
      "tests/isolation/harness.isolation.test.ts",
    );
  });
});
