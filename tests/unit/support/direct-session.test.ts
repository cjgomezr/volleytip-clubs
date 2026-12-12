import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import {
  assertInsertDenied,
  assertNoColumnInsertable,
} from "../../support/direct-session";
import type { SchemaTable } from "../../support/expected-schema";
import type { RlsClient, RlsQueryError } from "../../support/rls";

const TABLE: SchemaTable = {
  name: "events",
  columns: ["id", "club_id", "title"],
  primaryKey: ["id"],
  hasPolicies: true,
};
const ROW = { id: "e1", club_id: "b", title: "Entrenamiento" };
const ONE_COLUMN = { club_id: "b" };

const denied = (message: string): RlsQueryError => ({ code: "42501", message });
const TABLE_DENIED = denied("permission denied for table events");
const POLICY_DENIED = denied(
  'new row violates row-level security policy for table "events"',
);

/** Un socio cuya base contesta a cada `insert` lo que diga `answer`. */
function attackerWhose(
  answer: (row: object) => RlsQueryError | null,
): RlsClient {
  const client = {
    from: () => ({
      insert: async (row: object) => {
        const error = answer(row);
        return { count: error === null ? 1 : null, error };
      },
    }),
  } as unknown as SupabaseClient;
  return { kind: "rls-client", role: "authenticated", client };
}

describe("una inserción negada", () => {
  it.each([TABLE_DENIED, POLICY_DENIED])(
    "vale si dice $message",
    async (error) => {
      await expect(
        assertInsertDenied(
          attackerWhose(() => error),
          TABLE,
          [ROW],
        ),
      ).resolves.toBeUndefined();
    },
  );

  it.each([
    denied("permission denied for table news_posts"),
    denied("permission denied for table events_archive"),
    denied("permission denied for function are_valid_weekdays"),
    { code: "23503", message: "violates foreign key constraint" },
  ])("no vale si dice $message", async (error) => {
    await expect(
      assertInsertDenied(
        attackerWhose(() => error),
        TABLE,
        [ROW],
      ),
    ).rejects.toThrow(error.message);
  });

  it("no vale si la fila entró", async () => {
    await expect(
      assertInsertDenied(
        attackerWhose(() => null),
        TABLE,
        [ROW],
      ),
    ).rejects.toThrow(/devolvió 1 fila/);
  });
});

describe("el permiso de inserción por columna", () => {
  const attempt = (answer: (row: object) => RlsQueryError | null) =>
    assertNoColumnInsertable(attackerWhose(answer), TABLE, {
      row: ROW,
      requiredColumns: ONE_COLUMN,
    });

  it("se descubre cuando la fila entera lo tapa", async () => {
    await expect(
      attempt((row) =>
        "title" in row
          ? TABLE_DENIED
          : { code: "23502", message: "violates not-null constraint" },
      ),
    ).rejects.toThrow(/not-null/);
  });

  it("no existe si la tabla niega también la columna sola", async () => {
    await expect(attempt(() => TABLE_DENIED)).resolves.toBeUndefined();
  });

  it("no se busca si quien juzga la fila es la política", async () => {
    await expect(attempt(() => POLICY_DENIED)).resolves.toBeUndefined();
  });

  it("no se da por bueno si la fila entera falló por otra cosa", async () => {
    await expect(
      attempt(() => ({ message: "TypeError: fetch failed" })),
    ).rejects.toThrow(/fetch failed/);
  });
});
