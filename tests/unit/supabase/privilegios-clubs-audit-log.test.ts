import { expect, it } from "vitest";
import {
  type RunResult,
  type TemporaryDatabase,
  applyRepositoryMigrations,
  describeConPostgres,
  freshDatabase,
  migratedDatabase,
} from "../../support/postgres";

/**
 * Los privilegios de `public.clubs` y `public.audit_log` para los dos roles que
 * alcanza la llave anónima. Son la mitad de la frontera de NFR-004 que RLS no
 * cubre: `truncate`, `trigger` y `references` no los filtra ninguna policy, así
 * que una tabla que nace con todos los privilegios concedidos (lo que hace el
 * `pg_default_acl` de este proyecto de Supabase, reproducido en
 * `supabase/ci/roles.sql`) se puede vaciar con la llave que viaja en cada
 * petición del navegador.
 *
 * Se comprueba con una consulta al catálogo y no leyendo el SQL: el privilegio
 * que cuenta es el que la base dice tener después de aplicar el histórico
 * completo, no el que una migración parece conceder.
 */

/** Los privilegios que la base atribuye a `grantee` sobre `table`, ordenados.
 * `role_table_grants` es la misma vista que usa `supabase/ci/schema-snapshot.sql`. */
async function privilegesOf(
  database: TemporaryDatabase,
  table: string,
  grantee: string,
): Promise<string[]> {
  const rows = await database.query(
    `select privilege_type
       from information_schema.role_table_grants
      where table_schema = 'public'
        and table_name = '${table}'
        and grantee = '${grantee}'
      order by privilege_type`,
  );
  return rows === "" ? [] : rows.split("\n");
}

/** Envuelve `sql` en el `set role` que PostgREST hace antes de cada consulta.
 * Sin claims del JWT a propósito: aquí se miran privilegios, no policies. */
function asRole(
  role: "anon" | "authenticated" | "service_role",
  sql: string,
): string {
  return `set role ${role}; ${sql}`;
}

/** Escribe un evento en la bitácora como lo hace la aplicación: con la llave de
 * servicio, que es el único camino de escritura que NFR-010 permite. */
async function insertAuditEvent(
  database: TemporaryDatabase,
): Promise<RunResult> {
  const clubId = await database.query(
    "select id from public.clubs where slug = 'victoria-seadragons'",
  );
  return database.attempt(
    asRole(
      "service_role",
      `insert into public.audit_log
         (club_id, actor_id, action, entity_type, entity_id, result)
       values ('${clubId}', gen_random_uuid(), 'sign_in', 'member', 'm-1', 'success')`,
    ),
  );
}

describeConPostgres("privilegios de clubs", () => {
  it("no deja a anon ningún privilegio sobre la tabla entera", async () => {
    // Hasta `0008_sonda_salud` conservaba `select` porque la sonda de
    // /api/v1/health leía esta tabla con la llave anónima. Ahora la sonda
    // llama a `public.health_probe()`. Las columnas de la marca, que
    // `0022_club_brand` le concedió aparte, se las quitó
    // `0097_clubs_private_read`: lo comprueba
    // `clubs-public-read-migration.test.ts`.
    const database = await migratedDatabase();

    expect(await privilegesOf(database, "clubs", "anon")).toEqual([]);
  });

  it("no deja a authenticated truncar, disparar ni referenciar la tabla", async () => {
    const database = await migratedDatabase();

    // `select` y nada más, así que de los tres que RLS no filtra (`truncate`,
    // `trigger` y `references`) no queda ninguno.
    expect(await privilegesOf(database, "clubs", "authenticated")).toEqual([
      "SELECT",
    ]);
  });
});

describeConPostgres("privilegios de audit_log", () => {
  it("no deja a anon ningún privilegio", async () => {
    const database = await migratedDatabase();

    expect(await privilegesOf(database, "audit_log", "anon")).toEqual([]);
  });

  it("no deja a authenticated ningún privilegio, empezando por los tres que RLS no filtra", async () => {
    // NFR-010: la bitácora la escribe el servidor con la llave de servicio y no
    // la edita quien audita. Hoy ni la lee: su policy de lectura niega a todo
    // `authenticated` hasta que E3 traiga el rol Admin, así que el privilegio
    // que necesita es ninguno.
    const database = await migratedDatabase();

    expect(await privilegesOf(database, "audit_log", "authenticated")).toEqual(
      [],
    );
  });
});

describeConPostgres("privilegios", () => {
  it("no deja a una sesión autenticada truncar clubs", async () => {
    const database = await migratedDatabase();

    const intento = await database.attempt(
      asRole("authenticated", "truncate public.clubs cascade"),
    );

    expect(intento.code).toBeGreaterThan(0);
    expect(intento.stderr).toMatch(/permission denied for table clubs/);
    expect(await database.query("select count(*) from public.clubs")).toBe("1");
  });

  it("no deja a una sesión autenticada truncar audit_log", async () => {
    const database = await migratedDatabase();
    await insertAuditEvent(database);

    const intento = await database.attempt(
      asRole("authenticated", "truncate public.audit_log"),
    );

    expect(intento.code).toBeGreaterThan(0);
    expect(intento.stderr).toMatch(/permission denied for table audit_log/);
    // La fila sigue ahí: sin esto el caso pasaría igual contra una tabla vacía,
    // donde truncar no se nota.
    expect(await database.query("select count(*) from public.audit_log")).toBe(
      "1",
    );
  });

  it("no deja a un cliente anónimo tocar la bitácora ni para mirarla", async () => {
    const database = await migratedDatabase();

    const lectura = await database.attempt(
      asRole("anon", "select id from public.audit_log"),
    );

    expect(lectura.code).toBeGreaterThan(0);
    expect(lectura.stderr).toMatch(/permission denied for table audit_log/);
  });

  it("no deja a un cliente anónimo leer clubs", async () => {
    // Un rechazo claro y no una lista vacía: sin el privilegio, la base no
    // llega a preguntarle a RLS.
    const database = await migratedDatabase();

    const lectura = await database.attempt(
      asRole("anon", "select id from public.clubs limit 1"),
    );

    expect(lectura.code).toBeGreaterThan(0);
    expect(lectura.stderr).toMatch(/permission denied for table clubs/);
  });

  it("sigue dejando a la llave de servicio escribir en la bitácora", async () => {
    // NFR-010 y `recordAuditEvent` (src/lib/audit/audit-log.ts): el único
    // camino de escritura de la bitácora es la llave de servicio, y este
    // ticket no lo toca.
    const database = await migratedDatabase();

    const escritura = await insertAuditEvent(database);

    expect(escritura.code, escritura.stderr).toBe(0);
    expect(await database.query("select count(*) from public.audit_log")).toBe(
      "1",
    );
  });
});

describeConPostgres("migración 0004", () => {
  it("es idempotente: aplicada dos veces no falla ni cambia los privilegios", async () => {
    const database = await migratedDatabase();
    const despuesDeLaPrimera = await database.snapshot();

    const segunda = await applyRepositoryMigrations(database);

    expect(segunda.code, segunda.stderr).toBe(0);
    // La comparación sólo vale si la descripción trae las líneas que importan:
    // dos cadenas vacías también son iguales.
    expect(despuesDeLaPrimera).toMatch(/grant clubs authenticated SELECT/);
    expect(despuesDeLaPrimera).not.toMatch(/grant clubs anon /);
    expect(await database.snapshot()).toBe(despuesDeLaPrimera);
  });

  it("quita los privilegios aunque la tabla naciera con todos concedidos", async () => {
    // El sustrato importa: si esta base no reprodujera el `pg_default_acl` del
    // proyecto de Supabase, los casos de arriba pasarían por la ausencia del
    // privilegio y no por la migración, y el verde sería falso.
    const database = await freshDatabase();
    const sinMigrar = await database.query(
      `select count(*)
         from pg_default_acl d
         join pg_namespace n on n.oid = d.defaclnamespace
        where n.nspname = 'public' and d.defaclobjtype = 'r'`,
    );
    expect(sinMigrar).not.toBe("0");

    const aplicadas = await applyRepositoryMigrations(database);

    expect(aplicadas.code, aplicadas.stderr).toBe(0);
    expect(await privilegesOf(database, "audit_log", "anon")).toEqual([]);
  });
});
