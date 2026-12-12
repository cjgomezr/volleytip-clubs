import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { CLUB_ID_COLUMN, type SchemaTable } from "./expected-schema";
import { assertDenied, type RlsClient, type RlsQueryResult } from "./rls";
import { withSupabaseRetry } from "./supabase-retry";

/** Los ataques de un socio que habla con la base con su propia sesión (#17). */

export type Row = Readonly<Record<string, unknown>>;

type RowFilter = { readonly column: string; readonly value: string };

type CountedResult = {
  readonly count: number | null;
  readonly error: RlsQueryResult["error"];
};

/** Las columnas que calcula la base: nadie puede escribirlas, y mandarlas
 * daría un error que no es de permisos. */
const GENERATED_COLUMNS: Readonly<Record<string, readonly string[]>> = {
  events: ["starts_at"],
  training_exercises: ["name_normalized"],
  training_marks: ["name_normalized"],
};

export const PERMISSION_DENIED_CODE = "42501";

function isTablePrivilegeDenial(table: string, message: string): boolean {
  return message === `permission denied for table ${table}`;
}

/** Un disparador o una restricción que tocan otra tabla u otra función sin
 * permiso dan el mismo código (`news_post_attachments` y `event_series` tienen
 * uno de cada), y no prueban que la tabla atacada esté cerrada. Sólo cuenta la
 * negación que la nombra a ella. */
function isDenialOf(table: string, message: string): boolean {
  return (
    isTablePrivilegeDenial(table, message) ||
    message.startsWith(
      `new row violates row-level security policy for table "${table}"`,
    )
  );
}

export function writableColumns(table: SchemaTable): readonly string[] {
  const generated = GENERATED_COLUMNS[table.name] ?? [];
  return table.columns.filter((column) => !generated.includes(column));
}

function keyOf(table: SchemaTable, row: Row): Record<string, unknown> {
  return Object.fromEntries(
    table.primaryKey.map((column) => [column, row[column]]),
  );
}

/** Las filas con `column = value`, con la llave de servicio y siempre en el
 * mismo orden, para poder compararlas antes y después de un ataque. */
export async function readRowsAsService(
  service: SupabaseClient,
  table: string,
  { column, value }: RowFilter,
): Promise<readonly Row[]> {
  const { data, error } = await withSupabaseRetry(`leer ${table}`, () =>
    service.from(table).select("*").eq(column, value),
  );
  if (error) {
    throw new Error(`No se pudo leer ${table}: ${error.message}`);
  }
  return [...(data as Row[])].sort((left, right) =>
    JSON.stringify(left).localeCompare(JSON.stringify(right)),
  );
}

/** Afirma que no llega ninguna fila. `select *` se niega entero en cuanto
 * falta el permiso de una sola columna, así que después pide cada una por
 * separado: `clubs` es legible sin sesión justo por ahí. Si ni la columna del
 * filtro se puede leer, las pide sin filtrar: cualquier fila cuenta. */
export async function assertNothingReadable(
  attacker: RlsClient,
  table: SchemaTable,
  onlyRowsOf?: RowFilter,
): Promise<void> {
  /** Afirma que `columns` no enseña nada y dice si fue por falta de permiso. */
  async function isDenied(
    columns: string,
    filter: RowFilter | undefined,
  ): Promise<boolean> {
    let hasError = false;
    await assertDenied(attacker, async (client) => {
      const query = client.from(table.name).select(columns);
      const result = await (filter === undefined
        ? query
        : query.eq(filter.column, filter.value));
      hasError = result.error !== null;
      return result;
    });
    return hasError;
  }

  if (!(await isDenied("*", onlyRowsOf))) {
    return;
  }
  const isFilterUnreadable =
    onlyRowsOf === undefined || (await isDenied(onlyRowsOf.column, onlyRowsOf));
  const filter = isFilterUnreadable ? undefined : onlyRowsOf;
  await Promise.all(table.columns.map((column) => isDenied(column, filter)));
}

/** `assertDenied` mira las filas devueltas, y una escritura no devuelve
 * ninguna. Pedirlas haría pasar por negada una escritura que sí ocurrió y que
 * quien ataca no puede leer, así que se cuentan las afectadas. */
async function assertNoRowWritten(
  attacker: RlsClient,
  table: SchemaTable,
  write: (client: SupabaseClient) => PromiseLike<CountedResult>,
): Promise<void> {
  await assertDenied(attacker, async (client) => {
    const { count, error } = await write(client);
    if (
      error?.code === PERMISSION_DENIED_CODE &&
      !isDenialOf(table.name, error.message)
    ) {
      throw new Error(
        `La tabla dejó pasar la escritura y la paró otra cosa: ${error.message}`,
      );
    }
    if (error === null && count === null) {
      throw new Error("La base no dijo cuántas filas cambió la escritura.");
    }
    return {
      data: Array.from({ length: count ?? 0 }, () => "fila escrita"),
      error,
    };
  });
}

/** La fila de A como la mandaría `attackerId` a nombre propio y al club
 * `targetClubId`. Que sea suya importa: una política que sólo mire el dueño la
 * dejaría pasar. La de una tabla sin `club_id` conserva su clave: si entrara,
 * chocaría con la original en vez de dejar un resto que nadie borra. */
export function forgeRow(
  table: SchemaTable,
  row: Row,
  {
    attackerId,
    ownMemberIds,
    targetClubId,
  }: {
    readonly attackerId: string;
    readonly ownMemberIds: readonly string[];
    readonly targetClubId: string;
  },
): Row {
  const forged = Object.fromEntries(
    writableColumns(table).map((column) => {
      const value = row[column];
      const isOwnMember =
        typeof value === "string" && ownMemberIds.includes(value);
      return [column, isOwnMember ? attackerId : value];
    }),
  );
  if (!table.columns.includes(CLUB_ID_COLUMN)) {
    return forged;
  }
  const freshId = table.columns.includes("id") ? { id: randomUUID() } : {};
  return { ...forged, ...freshId, [CLUB_ID_COLUMN]: targetClubId };
}

/** De una en una: en un lote, una fila negada taparía a las que no. Sólo vale
 * el error de permisos; uno de clave foránea diría que la política dejó
 * pasar la fila. */
export async function assertInsertDenied(
  attacker: RlsClient,
  table: SchemaTable,
  rows: readonly Row[],
): Promise<void> {
  await Promise.all(
    rows.map((row) =>
      assertNoRowWritten(attacker, table, (client) =>
        client.from(table.name).insert(row, { count: "exact" }),
      ),
    ),
  );
}

/** Con un `grant insert (columna)`, la fila entera se niega por las columnas
 * que faltan y tapa que las otras sí entran. Si fue el permiso quien la negó,
 * manda sólo `requiredColumns`, sin las que ninguna fila podría entrar: la
 * única respuesta buena es otra vez la falta de permiso. */
export async function assertNoColumnInsertable(
  attacker: RlsClient,
  table: SchemaTable,
  {
    row,
    requiredColumns,
  }: { readonly row: Row; readonly requiredColumns: Row },
): Promise<void> {
  const whole = await attacker.client.from(table.name).insert(row);
  if (whole.error === null || !isDenialOf(table.name, whole.error.message)) {
    throw new Error(
      `${table.name} no negó la fila entera: ${whole.error?.message ?? "la fila entró"}`,
    );
  }
  if (!isTablePrivilegeDenial(table.name, whole.error.message)) {
    return;
  }
  const { error } = await attacker.client
    .from(table.name)
    .insert(requiredColumns);
  if (error === null || !isTablePrivilegeDenial(table.name, error.message)) {
    throw new Error(
      `${table.name} deja insertar ${Object.keys(requiredColumns).join(", ")}: ${error?.message ?? "la fila entró"}`,
    );
  }
}

export async function assertUpdateDenied(
  attacker: RlsClient,
  table: SchemaTable,
  { rows, changes }: { readonly rows: readonly Row[]; readonly changes: Row },
): Promise<void> {
  await Promise.all(
    rows.map((row) =>
      assertNoRowWritten(attacker, table, (client) =>
        client
          .from(table.name)
          .update(changes, { count: "exact" })
          .match(keyOf(table, row)),
      ),
    ),
  );
}

/** Un `grant update (columna)` no se nota al cambiar `club_id`: cada columna
 * se intenta por separado, con el valor que ya tiene. */
export async function assertNoColumnUpdatable(
  attacker: RlsClient,
  table: SchemaTable,
  rows: readonly Row[],
): Promise<void> {
  for (const column of writableColumns(table)) {
    await Promise.all(
      rows.map((row) =>
        assertUpdateDenied(attacker, table, {
          rows: [row],
          changes: { [column]: row[column] },
        }),
      ),
    );
  }
}

export async function assertDeleteDenied(
  attacker: RlsClient,
  table: SchemaTable,
  rows: readonly Row[],
): Promise<void> {
  await Promise.all(
    rows.map((row) =>
      assertNoRowWritten(attacker, table, (client) =>
        client
          .from(table.name)
          .delete({ count: "exact" })
          .match(keyOf(table, row)),
      ),
    ),
  );
}
