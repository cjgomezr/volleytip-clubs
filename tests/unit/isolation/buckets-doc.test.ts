// @vitest-environment node
import { existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  parseBucketTable,
  readDocumentedBuckets,
} from "../../support/buckets-doc";
import {
  parseBucketVisibility,
  readIsolationSources,
  readMigrationBuckets,
} from "../../support/isolation-sources";

const MIGRATIONS_DIR = "supabase/migrations/";
const HELP =
  "la tabla de buckets de docs/entornos.md no coincide con las migraciones";

describe("tabla de buckets de docs/entornos.md", () => {
  it("lista los buckets de las migraciones, cada uno con su visibilidad", () => {
    const documented = readDocumentedBuckets()
      .filter(({ createdBy }) => createdBy.startsWith(MIGRATIONS_DIR))
      .map(({ bucket, isPublic }) => ({ bucket, isPublic }));

    expect(documented, HELP).toEqual(readMigrationBuckets());
  });

  it("lista los buckets que nombra el código de la app", () => {
    const documented = readDocumentedBuckets().map(({ bucket }) => bucket);

    expect(documented, HELP).toEqual(
      expect.arrayContaining([...readIsolationSources().buckets]),
    );
  });

  it("dice de cada uno qué archivo lo crea y por qué se ve o no", () => {
    for (const { bucket, createdBy, reason } of readDocumentedBuckets()) {
      expect(existsSync(createdBy), `${bucket}: ${createdBy}`).toBe(true);
      expect(reason, bucket).not.toBe("");
    }
  });
});

describe("parseBucketTable", () => {
  it("lee sólo las filas de su sección", () => {
    const doc = [
      "| `otra` | público | `x` | y |",
      "## Buckets de Storage",
      "| Bucket | Visibilidad | Lo crea | Qué guarda |",
      "| --- | --- | --- | --- |",
      "| `logos` | público | `a.sql` | El logo. |",
      "## Otra sección",
      "| `variable` | privado | `b` | c |",
    ].join("\n");

    expect(parseBucketTable(doc)).toEqual([
      {
        bucket: "logos",
        isPublic: true,
        createdBy: "a.sql",
        reason: "El logo.",
      },
    ]);
  });

  it("se niega a seguir con una visibilidad que no conoce", () => {
    const doc = "## Buckets de Storage\n| `logos` | a medias | `a.sql` | b |";

    expect(() => parseBucketTable(doc)).toThrow(/a medias/);
  });

  it("se niega a seguir sin la sección", () => {
    expect(() => parseBucketTable("# Entornos")).toThrow(/Buckets de Storage/);
  });
});

describe("parseBucketVisibility", () => {
  it("lee la visibilidad de cada fila, con comentarios de por medio", () => {
    const migration = `
      insert into storage.buckets (id, name, public, file_size_limit)
      values
        ('covers', 'covers', false, -- 10 MB
         10485760),
        ('logos', 'logos', true, 524288)
      on conflict (id) do update set public = excluded.public;
    `;

    expect(parseBucketVisibility(migration)).toEqual([
      { bucket: "covers", isPublic: false },
      { bucket: "logos", isPublic: true },
    ]);
  });

  it.each([
    [
      "sin la columna public",
      "insert into storage.buckets (id, name) values ('covers', 'covers');",
    ],
    [
      "con las columnas en otro orden",
      "insert into storage.buckets (public, id, name) values (true, 'covers', 'covers');",
    ],
    [
      "con un update posterior",
      "update storage.buckets set public = true where id = 'covers';",
    ],
  ])("se niega a seguir %s", (_case, migration) => {
    expect(() => parseBucketVisibility(migration)).toThrow(/storage\.buckets/);
  });
});
