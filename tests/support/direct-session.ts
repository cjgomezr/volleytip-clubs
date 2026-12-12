import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { CLUB_ID_COLUMN, type SchemaTable } from "./expected-schema";
import { assertDenied, type RlsClient, type RlsQueryResult } from "./rls";
import { withSupabaseRetry } from "./supabase-retry";

/** Los ataques de un socio que habla con la base con su propia sesión (#17). */

export type Row = Readonly<Record<string, unknown>>;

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

/** Una restricción que llama a una función sin permiso da el mismo código
 * (`event_series` tiene una), pero para entonces la política ya dejó pasar la
 * fila. Sólo cuenta la negación de la tabla o la de la política. */
const TABLE_DENIAL =
  /^(permission denied for table|new row violates row-level security policy)/;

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
  { column, value }: { readonly column: string; readonly value: string },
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
 * separado: `clubs` es legible sin sesión justo por ahí. */
export async function assertNothingReadable(
  attacker: RlsClient,
  table: SchemaTable,
  onlyRowsOf?: { readonly column: string; readonly value: string },
): Promise<void> {
  let isWholeRowDenied = false;
  await assertDenied(attacker, async (client) => {
    const query = client.from(table.name).select("*");
    const result = await (onlyRowsOf === undefined
      ? query
      : query.eq(onlyRowsOf.column, onlyRowsOf.value));
    isWholeRowDenied = result.error !== null;
    return result;
  });
  if (!isWholeRowDenied) {
    return;
  }
  await Promise.all(
    table.columns.map((column) =>
      assertDenied(attacker, (client) =>
        client.from(table.name).select(column),
      ),
    ),
  );
}

/** `assertDenied` mira las filas devueltas, y una escritura no devuelve
 * ninguna. Pedirlas haría pasar por negada una escritura que sí ocurrió y que
 * quien ataca no puede leer, así que se cuentan las afectadas. */
async function assertNoRowWritten(
  attacker: RlsClient,
  write: (client: SupabaseClient) => PromiseLike<CountedResult>,
): Promise<void> {
  await assertDenied(attacker, async (client) => {
    const { count, error } = await write(client);
    if (
      error?.code === PERMISSION_DENIED_CODE &&
      !TABLE_DENIAL.test(error.message)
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
      assertNoRowWritten(attacker, (client) =>
        client.from(table.name).insert(row, { count: "exact" }),
      ),
    ),
  );
}

export async function assertUpdateDenied(
  attacker: RlsClient,
  table: SchemaTable,
  { rows, changes }: { readonly rows: readonly Row[]; readonly changes: Row },
): Promise<void> {
  await Promise.all(
    rows.map((row) =>
      assertNoRowWritten(attacker, (client) =>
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
      assertNoRowWritten(attacker, (client) =>
        client
          .from(table.name)
          .delete({ count: "exact" })
          .match(keyOf(table, row)),
      ),
    ),
  );
}
