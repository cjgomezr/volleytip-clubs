// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createServiceRoleClient } from "@/lib/supabase/service-client";
import {
  assertDeleteDenied,
  assertInsertDenied,
  assertNoColumnInsertable,
  assertNoColumnUpdatable,
  assertNothingReadable,
  assertUpdateDenied,
  forgeRow,
  PERMISSION_DENIED_CODE,
  readRowsAsService,
  type Row,
} from "../support/direct-session";
import {
  readExpectedSchema,
  type SchemaFunction,
  type SchemaTable,
  tablesWithoutCase,
} from "../support/expected-schema";
import { createRlsClient, type RlsClient } from "../support/rls";
import { describeSupabaseFailure } from "../support/supabase-retry";
import type { TestClub } from "../support/two-clubs";
import { describeWithTwoClubs } from "../support/two-clubs-context";
import { CLUB_MEMBERS, type ClubMemberKey } from "../support/two-clubs-dataset";
import {
  type ApiRole,
  CALLABLE_FUNCTIONS,
  type ClubIdentifiers,
  UNPUBLISHED_FUNCTIONS,
} from "./callable-functions";
import { KNOWN_TABLE_READ_LEAKS, type KnownTableReadLeak } from "./known-leaks";

/**
 * Un socio puede saltarse la app y hablar con la base con su sesión y la llave
 * anónima, que es pública (#17, RF-4 del PRD de V1). Aquí lo intenta cada
 * socio de A contra todo lo de B, y también quien no tiene sesión.
 *
 * Las tablas y las funciones salen de `schema-expected.txt`: una nueva entra
 * sola en todos los ataques.
 */

const schema = readExpectedSchema();

/** Las que no llevan `club_id`: qué intenta cambiarles quien ataca. */
const CHANGES_WITHOUT_CLUB_ID: Readonly<Record<string, Row>> = {
  clubs: { name: "Club robado" },
  stripe_events: { type: "evento.robado" },
};
const TABLES_WITH_CLUB_ID = schema.tables.filter(
  ({ name }) => !(name in CHANGES_WITHOUT_CLUB_ID),
);

const ATTACKERS = CLUB_MEMBERS.map(({ key, role, isActive }) => ({
  key,
  attacker: isActive ? role : `${role} de baja`,
}));
const MEMBER_ATTACKS = schema.tables.flatMap((table) =>
  ATTACKERS.map((attacker) => ({ ...attacker, name: table.name, table })),
);

/** PostgREST no encuentra la función: no está publicada. */
const FUNCTION_NOT_FOUND_CODE = "PGRST202";
/** Lo que dice `assertDenied` cuando sí recibe filas, y sólo entonces. */
const ROWS_RETURNED = /pero devolvió \d+ fila/;

function isCallableBy(role: ApiRole, name: string): boolean {
  return CALLABLE_FUNCTIONS[name]?.roles.includes(role) ?? false;
}

function nullArguments({ args }: SchemaFunction): Record<string, null> {
  return Object.fromEntries(args.map(({ name }) => [name, null]));
}

/** Afirma que no se ve nada o, si la fuga es conocida, que sigue ahí. */
async function expectNoRows(
  attempt: Promise<void>,
  table: string,
  reader: KnownTableReadLeak["reader"],
): Promise<void> {
  const leak = KNOWN_TABLE_READ_LEAKS.find(
    (known) => known.table === table && known.reader === reader,
  );
  if (leak === undefined) {
    await attempt;
    return;
  }
  await expect(
    attempt,
    `la fuga #${leak.issue} de ${table} (${reader}) ya no está: quítala de tests/isolation/known-leaks.ts`,
  ).rejects.toThrow(ROWS_RETURNED);
}

describe("los casos de la suite", () => {
  it("cada tabla del esquema tiene el suyo", () => {
    expect(
      tablesWithoutCase(schema.tables, Object.keys(CHANGES_WITHOUT_CLUB_ID)),
      "sin club_id, una tabla necesita su caso en CHANGES_WITHOUT_CLUB_ID",
    ).toEqual([]);
  });

  it("cada fuga conocida nombra una tabla que existe", () => {
    const tables = schema.tables.map(({ name }) => name);

    for (const { table } of KNOWN_TABLE_READ_LEAKS) {
      expect(tables).toContain(table);
    }
  });

  it("cada función de las listas existe", () => {
    const functions = schema.functions.map(({ name }) => name);

    for (const name of [
      ...Object.keys(CALLABLE_FUNCTIONS),
      ...Object.keys(UNPUBLISHED_FUNCTIONS),
    ]) {
      expect(functions).toContain(name);
    }
  });

  it("cada función permitida que recibe un identificador dice cómo atacarla", () => {
    const unattacked = schema.functions.filter(
      ({ name, args }) =>
        name in CALLABLE_FUNCTIONS &&
        args.some(({ type }) => type.startsWith("uuid")) &&
        CALLABLE_FUNCTIONS[name]?.identifiers === undefined,
    );

    expect(unattacked).toEqual([]);
  });
});

describeWithTwoClubs(
  "sesión directa a la base",
  ({ clubs, unseededTables }) => {
    const service = createServiceRoleClient(process.env);
    // `stripe_events` no es de ningún club y nadie la siembra. Vacía, una
    // política abierta pasaría por cerrada.
    const stripeEvent = {
      id: `evt_isolation_${clubs.runId}`,
      type: "isolation.test",
      created: "2026-01-01T00:00:00+00:00",
    };
    const members = new Map<ClubMemberKey, RlsClient>();
    let anonymous: RlsClient;

    const rowsFilter = ({ name }: SchemaTable, club: TestClub) => {
      if (name === "stripe_events") {
        return { column: "id", value: stripeEvent.id };
      }
      return { column: name === "clubs" ? "id" : "club_id", value: club.id };
    };

    function memberSession(key: ClubMemberKey): RlsClient {
      const session = members.get(key);
      if (session === undefined) {
        throw new Error(`El socio ${key} de A no tiene sesión.`);
      }
      return session;
    }

    async function readRows(
      table: SchemaTable,
      club: TestClub,
    ): Promise<readonly Row[]> {
      const rows = await readRowsAsService(
        service,
        table.name,
        rowsFilter(table, club),
      );
      expect(rows, `${table.name} está vacía: no hay qué atacar`).not.toEqual(
        [],
      );
      return rows;
    }

    /** Ataca las filas de un club y comprueba que siguen como estaban. */
    async function expectIntact(
      table: SchemaTable,
      club: TestClub,
      attack: (rows: readonly Row[]) => Promise<void>,
    ): Promise<void> {
      const before = await readRows(table, club);
      await attack(before);
      expect(await readRows(table, club)).toEqual(before);
    }

    beforeAll(async () => {
      anonymous = await createRlsClient({ role: "anon" }, process.env);
      for (const { key } of CLUB_MEMBERS) {
        const { email, password } = clubs.a.members[key];
        members.set(
          key,
          await createRlsClient(
            { role: "authenticated", email, password },
            process.env,
          ),
        );
      }
      const failure = await describeSupabaseFailure(
        "sembrar stripe_events",
        () => service.from("stripe_events").insert(stripeEvent),
      );
      expect(failure).toBeNull();
    });

    afterAll(async () => {
      const failure = await describeSupabaseFailure(
        "borrar de stripe_events",
        () => service.from("stripe_events").delete().eq("id", stripeEvent.id),
      );
      expect(failure).toBeNull();
    });

    it.each(ATTACKERS)(
      "el $attacker de A lee su propia ficha: la sesión es de verdad",
      async ({ key }) => {
        const { data, error } = await memberSession(key)
          .client.from("members")
          .select("user_id");

        expect(error).toBeNull();
        expect(data).toEqual([{ user_id: clubs.a.members[key].userId }]);
      },
    );

    describe("tablas · lectura", () => {
      it.each(MEMBER_ATTACKS)(
        "$name no enseña ninguna fila de B al $attacker de A",
        async ({ name, table, key }) => {
          await expectNoRows(
            assertNothingReadable(
              memberSession(key),
              table,
              rowsFilter(table, clubs.b),
            ),
            name,
            "con sesión",
          );
        },
      );

      it.each(schema.tables.filter(({ hasPolicies }) => !hasPolicies))(
        "$name, sin ninguna política, niega la lectura a un miembro",
        async ({ name }) => {
          const { error } = await memberSession("admin")
            .client.from(name)
            .select("*");

          expect(error?.code).toBe(PERMISSION_DENIED_CODE);
        },
      );
    });

    describe("tablas · sin sesión", () => {
      it.each(schema.tables)("$name no enseña ninguna fila", async (table) => {
        await expectNoRows(
          assertNothingReadable(anonymous, table),
          table.name,
          "sin sesión",
        );
      });
    });

    describe("tablas · escritura", () => {
      // Donde `directory_email_sends` no se puede borrar, no se siembra.
      const seededOnly = <T extends { readonly name: string }>(
        cases: readonly T[],
      ) => cases.filter(({ name }) => !unseededTables.includes(name));
      const attacks = seededOnly(MEMBER_ATTACKS);
      const ownMemberIds = Object.values(clubs.a.members).map(
        ({ userId }) => userId,
      );

      it.each(attacks)(
        "$name rechaza una fila nueva para B del $attacker de A",
        async ({ table, key }) => {
          const rows = (await readRows(table, clubs.a)).map((row) =>
            forgeRow(table, row, {
              attackerId: clubs.a.members[key].userId,
              ownMemberIds,
              targetClubId: clubs.b.id,
            }),
          );

          await expectIntact(table, clubs.b, () =>
            assertInsertDenied(memberSession(key), table, rows),
          );
        },
      );

      it.each(attacks)(
        "$name no deja al $attacker de A cambiar una fila de B",
        async ({ name, table, key }) => {
          const changes = CHANGES_WITHOUT_CLUB_ID[name] ?? {
            club_id: clubs.a.id,
          };

          await expectIntact(table, clubs.b, (rows) =>
            assertUpdateDenied(memberSession(key), table, { rows, changes }),
          );
        },
      );

      // Los permisos por columna son del rol de la base, el mismo para todos
      // los socios: basta con el que más puede.
      it.each(seededOnly(schema.tables))(
        "$name no deja al Admin de A insertar en B por una columna suelta",
        async (table) => {
          const [row] = await readRows(table, clubs.a);
          const requiredColumns = CHANGES_WITHOUT_CLUB_ID[table.name] ?? {
            club_id: clubs.b.id,
          };

          await expectIntact(table, clubs.b, () =>
            assertNoColumnInsertable(memberSession("admin"), table, {
              row: forgeRow(table, row ?? {}, {
                attackerId: clubs.a.members.admin.userId,
                ownMemberIds,
                targetClubId: clubs.b.id,
              }),
              requiredColumns,
            }),
          );
        },
      );

      it.each(seededOnly(schema.tables))(
        "$name no deja al Admin de A cambiar ninguna columna suelta de B",
        async (table) => {
          await expectIntact(table, clubs.b, (rows) =>
            assertNoColumnUpdatable(memberSession("admin"), table, rows),
          );
        },
      );

      it.each(attacks)(
        "$name no deja al $attacker de A borrar una fila de B",
        async ({ table, key }) => {
          await expectIntact(table, clubs.b, (rows) =>
            assertDeleteDenied(memberSession(key), table, rows),
          );
        },
      );

      it.each(
        seededOnly(
          TABLES_WITH_CLUB_ID.flatMap((table) =>
            ATTACKERS.map((attacker) => ({
              ...attacker,
              name: table.name,
              table,
            })),
          ),
        ),
      )(
        "$name no deja al $attacker de A pasar una fila de A a B",
        async ({ table, key }) => {
          await expectIntact(table, clubs.a, (rows) =>
            assertUpdateDenied(memberSession(key), table, {
              rows,
              changes: { club_id: clubs.b.id },
            }),
          );
        },
      );
    });

    describe("funciones", () => {
      const callers = [
        { role: "anon", caller: "un cliente sin sesión" },
        { role: "authenticated", caller: "un miembro con sesión" },
      ] as const;
      const calls = schema.functions.flatMap((fn) =>
        callers.map((caller) => ({ ...caller, name: fn.name, fn })),
      );
      const isUnpublished = ({ name, isTrigger }: SchemaFunction) =>
        isTrigger || name in UNPUBLISHED_FUNCTIONS;
      const sessionOf = (role: ApiRole) =>
        role === "anon" ? anonymous : memberSession("admin");
      const call = (role: ApiRole, fn: SchemaFunction) =>
        sessionOf(role).client.rpc(fn.name, nullArguments(fn));

      it.each(
        calls.filter(
          ({ role, name, fn }) =>
            !isUnpublished(fn) && !isCallableBy(role, name),
        ),
      )("$name se niega a $caller", async ({ role, name, fn }) => {
        const { error } = await call(role, fn);

        // El nombre también: una función que sí se ejecuta puede dar el mismo
        // código por una tabla de dentro.
        expect(error).toMatchObject({
          code: PERMISSION_DENIED_CODE,
          message: `permission denied for function ${name}`,
        });
      });

      it.each(calls.filter(({ fn }) => isUnpublished(fn)))(
        "$name no está publicada para $caller",
        async ({ role, fn }) => {
          const { error } = await call(role, fn);

          expect(error?.code).toBe(FUNCTION_NOT_FOUND_CODE);
        },
      );

      it.each(calls.filter(({ role, name }) => isCallableBy(role, name)))(
        "$name sigue permitida para $caller, como dice la lista",
        async ({ role, fn }) => {
          const { error } = await call(role, fn);

          expect(error).toBeNull();
        },
      );

      async function identifiersOf(club: TestClub): Promise<ClubIdentifiers> {
        const firstId = async (table: string, column: string) => {
          const [row] = await readRowsAsService(service, table, {
            column: "club_id",
            value: club.id,
          });
          return String(row?.[column]);
        };
        const groups = await readRowsAsService(service, "groups", {
          column: "club_id",
          value: club.id,
        });
        return {
          clubId: club.id,
          playerId: club.members.player.userId,
          groupIds: groups.map(({ id }) => String(id)),
          cycleId: await firstId("training_cycle_groups", "cycle_id"),
          splitId: await firstId("team_splits", "id"),
        };
      }

      const attackable = Object.entries(CALLABLE_FUNCTIONS).flatMap(
        ([name, { identifiers }]) =>
          identifiers === undefined ? [] : [{ name, ...identifiers }],
      );

      it.each(attackable)(
        "$name contesta que sí al $grantedTo de A con lo de A",
        async ({ name, argsFor, grantedTo }) => {
          const { data, error } = await memberSession(grantedTo).client.rpc(
            name,
            argsFor(await identifiersOf(clubs.a)),
          );

          expect(error).toBeNull();
          expect(data).toBe(true);
        },
      );

      it.each(
        attackable.flatMap((fn) =>
          ATTACKERS.map((attacker) => ({ ...fn, ...attacker })),
        ),
      )(
        "$name contesta que no al $attacker de A con lo de B",
        async ({ name, argsFor, key }) => {
          const { data, error } = await memberSession(key).client.rpc(
            name,
            argsFor(await identifiersOf(clubs.b)),
          );

          expect(error).toBeNull();
          expect(data).toBe(false);
        },
      );
    });
  },
);
