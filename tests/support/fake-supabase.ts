import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Un Supabase en memoria, con lo justo para probar sin red la siembra y la
 * limpieza de los clubes de prueba (#9). No finge claves foráneas,
 * disparadores ni permisos: eso lo prueba la suite de aislamiento.
 */

type FakeRow = Readonly<Record<string, unknown>>;
type RowFilter = (row: FakeRow) => boolean;
type FakeResult = {
  readonly data: unknown;
  readonly error: { readonly message: string } | null;
};

export type FakeSupabase = {
  readonly client: SupabaseClient;
  readonly rows: (table: string) => readonly FakeRow[];
  readonly everyRow: () => readonly FakeRow[];
  /** Los archivos subidos, como `bucket/ruta`. */
  readonly files: () => readonly string[];
  readonly insertRow: (table: string, row: FakeRow) => void;
  readonly deleteRows: (table: string, matches: RowFilter) => void;
  readonly failInsertsInto: (table: string, message: string) => void;
  readonly failDeletesFrom: (table: string, message: string) => void;
};

const SUCCESS: FakeResult = { data: null, error: null };

function failure(message: string): FakeResult {
  return { data: null, error: { message } };
}

/** Una consulta que acumula filtros y se resuelve al esperarla. */
class FakeQuery implements PromiseLike<FakeResult> {
  constructor(
    private readonly resolveWith: (matches: RowFilter) => FakeResult,
    private readonly filters: readonly RowFilter[] = [],
  ) {}

  private with(filter: RowFilter): FakeQuery {
    return new FakeQuery(this.resolveWith, [...this.filters, filter]);
  }

  eq(column: string, value: unknown): FakeQuery {
    return this.with((row) => row[column] === value);
  }

  in(column: string, values: readonly unknown[]): FakeQuery {
    return this.with((row) => values.includes(row[column]));
  }

  lt(column: string, value: string): FakeQuery {
    return this.with((row) => String(row[column]) < value);
  }

  /** Sólo prefijos (`algo%`), que es lo único que usa el arnés. */
  like(column: string, pattern: string): FakeQuery {
    const prefix = pattern.replace(/%$/, "");
    return this.with((row) => String(row[column]).startsWith(prefix));
  }

  then<Fulfilled = FakeResult, Rejected = never>(
    onFulfilled?:
      ((value: FakeResult) => Fulfilled | PromiseLike<Fulfilled>) | null,
    onRejected?: ((reason: unknown) => Rejected | PromiseLike<Rejected>) | null,
  ): Promise<Fulfilled | Rejected> {
    const matches: RowFilter = (row) =>
      this.filters.every((filter) => filter(row));
    return Promise.resolve(this.resolveWith(matches)).then(
      onFulfilled,
      onRejected,
    );
  }
}

function createFakeStorage(files: Set<string>): object {
  /** Un nivel, como Storage: una entrada sin `id` es una carpeta. */
  function list(bucket: string, folder: string): FakeResult {
    const prefix = `${bucket}/${folder}/`;
    const entries = new Map<string, string | null>();
    for (const file of files) {
      if (file.startsWith(prefix)) {
        const [name = "", ...rest] = file.slice(prefix.length).split("/");
        entries.set(name, rest.length > 0 ? null : file);
      }
    }
    return {
      data: [...entries].map(([name, id]) => ({ name, id })),
      error: null,
    };
  }

  return {
    from: (bucket: string) => ({
      upload: async (path: string) => {
        files.add(`${bucket}/${path}`);
        return SUCCESS;
      },
      list: async (folder: string) => list(bucket, folder),
      remove: async (paths: readonly string[]) => {
        for (const path of paths) {
          files.delete(`${bucket}/${path}`);
        }
        return SUCCESS;
      },
    }),
  };
}

export function createFakeSupabase(options: {
  readonly now: Date;
}): FakeSupabase {
  const tables = new Map<string, readonly FakeRow[]>();
  const files = new Set<string>();
  const insertFailures = new Map<string, string>();
  const deleteFailures = new Map<string, string>();

  const rows = (table: string) => tables.get(table) ?? [];

  function insertRow(table: string, row: FakeRow): void {
    const complete = { created_at: options.now.toISOString(), ...row };
    tables.set(table, [...rows(table), complete]);
  }

  function deleteRows(table: string, matches: RowFilter): void {
    tables.set(
      table,
      rows(table).filter((row) => !matches(row)),
    );
  }

  async function insert(
    table: string,
    inserted: FakeRow | readonly FakeRow[],
  ): Promise<FakeResult> {
    const message = insertFailures.get(table);
    if (message !== undefined) {
      return failure(message);
    }
    for (const row of [inserted].flat()) {
      insertRow(table, row as FakeRow);
    }
    return SUCCESS;
  }

  function from(table: string): object {
    return {
      insert: (inserted: FakeRow | readonly FakeRow[]) =>
        insert(table, inserted),
      select: () =>
        new FakeQuery((matches) => ({
          data: rows(table).filter(matches),
          error: null,
        })),
      delete: () =>
        new FakeQuery((matches) => {
          const message = deleteFailures.get(table);
          if (message !== undefined) {
            return failure(message);
          }
          deleteRows(table, matches);
          return SUCCESS;
        }),
    };
  }

  return {
    client: {
      from,
      storage: createFakeStorage(files),
    } as unknown as SupabaseClient,
    rows,
    everyRow: () => [...tables.values()].flat(),
    files: () => [...files],
    insertRow,
    deleteRows,
    failInsertsInto: (table, message) => {
      insertFailures.set(table, message);
    },
    failDeletesFrom: (table, message) => {
      deleteFailures.set(table, message);
    },
  };
}
