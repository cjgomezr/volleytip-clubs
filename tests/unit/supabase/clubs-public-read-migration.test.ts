import { expect, it } from "vitest";
import {
  applyRepositoryMigrations,
  databaseBeforeMigration,
  describeConPostgres,
  migratedDatabase,
  type TemporaryDatabase,
} from "../../support/postgres";

/**
 * `0097_clubs_private_read.sql` contra un Postgres desechable (#19, RF-7 y D4
 * del PRD de V1). Con muchos clubes en la misma base, leer `clubs`, los textos
 * de entrada o las redes sin sesión es leer la lista de clientes. `anon` se
 * queda sin nada y un miembro sólo ve las filas de su club.
 */

const THIS_TICKETS_MIGRATION = "0097";
const OWN_CLUB = "victoria-seadragons";
const OTHER_CLUB = "otro-club";
const MEMBER_ID = "11111111-1111-4111-8111-111111111111";
const NOT_A_MEMBER_ID = "22222222-2222-4222-8222-222222222222";

/** Cada tabla con la expresión que dice de qué club es la fila. */
const PRIVATE_TABLES = [
  ["clubs", "id"],
  ["club_sign_in_texts", "club_id"],
  ["club_social_links", "club_id"],
] as const;

const BRAND_COLUMNS = ["name", "initials", "accent_color", "logo_path"];

const RETIRED_POLICIES = [
  "clubs_select_anon",
  "clubs_select_authenticated",
  "club_sign_in_texts_select_public",
  "club_social_links_select_public",
];

function clubIdOf(database: TemporaryDatabase, slug: string): Promise<string> {
  return database.query(`select id from public.clubs where slug = '${slug}'`);
}

/** Dos clubes con textos y redes, y un miembro en el primero. */
async function seedTwoClubs(database: TemporaryDatabase): Promise<void> {
  await database.query(
    `insert into public.clubs (slug, name) values ('${OTHER_CLUB}', 'Otro Club');
     insert into public.club_sign_in_texts (club_id, locale, tagline)
       select id, 'es', 'Hola desde ' || slug from public.clubs;
     insert into public.club_social_links (club_id, network, url)
       select id, 'website', 'https://' || slug || '.example' from public.clubs;
     insert into auth.users (id) values ('${MEMBER_ID}'), ('${NOT_A_MEMBER_ID}');
     insert into public.members (user_id, club_id, full_name, email)
       select '${MEMBER_ID}', id, 'Ana Prueba', 'ana@example.test'
         from public.clubs where slug = '${OWN_CLUB}'`,
  );
}

function asUser(userId: string, sql: string): string {
  return `set role authenticated;
          set request.jwt.claims = '{"sub":"${userId}"}';
          ${sql}`;
}

describeConPostgres("la lectura sin sesión de los clubes", () => {
  it.each(PRIVATE_TABLES)("niega a anon la tabla %s", async (table, column) => {
    const database = await migratedDatabase();
    await seedTwoClubs(database);

    const reading = await database.attempt(
      `set role anon; select ${column} from public.${table}`,
    );

    expect(reading.code).toBeGreaterThan(0);
    expect(reading.stderr).toContain(`permission denied for table ${table}`);
  });

  it.each(BRAND_COLUMNS)(
    "niega a anon la columna clubs.%s, que antes leía",
    async (column) => {
      const database = await migratedDatabase();

      const reading = await database.attempt(
        `set role anon; select ${column} from public.clubs`,
      );

      expect(reading.code).toBeGreaterThan(0);
      expect(reading.stderr).toMatch(/permission denied for table clubs/);
    },
  );
});

describeConPostgres("la lectura con sesión de los clubes", () => {
  it.each(PRIVATE_TABLES)(
    "deja a un miembro leer en %s sólo lo de su club",
    async (table, column) => {
      const database = await migratedDatabase();
      await seedTwoClubs(database);

      const visibleClubs = await database.query(
        asUser(MEMBER_ID, `select ${column} from public.${table}`),
      );

      expect(visibleClubs).toBe(await clubIdOf(database, OWN_CLUB));
    },
  );

  it("no devuelve el otro club ni por su slug ni por su identificador", async () => {
    const database = await migratedDatabase();
    await seedTwoClubs(database);
    const otherClubId = await clubIdOf(database, OTHER_CLUB);

    const found = await database.query(
      asUser(
        MEMBER_ID,
        `select count(*) from public.clubs
          where slug = '${OTHER_CLUB}' or id = '${otherClubId}'`,
      ),
    );

    expect(found).toBe("0");
  });

  it.each(PRIVATE_TABLES)(
    "no deja ver ninguna fila de %s a quien tiene sesión pero no ficha",
    async (table) => {
      const database = await migratedDatabase();
      await seedTwoClubs(database);

      const visibleRows = await database.query(
        asUser(NOT_A_MEMBER_ID, `select count(*) from public.${table}`),
      );

      expect(visibleRows).toBe("0");
    },
  );
});

describeConPostgres("el esquema que deja la migración", () => {
  it("parte de una base que sí dejaba leer a anon", async () => {
    // Sin esto, los casos de arriba podrían pasar por otra migración.
    const database = await databaseBeforeMigration(THIS_TICKETS_MIGRATION);

    const snapshot = await database.snapshot();

    for (const policy of RETIRED_POLICIES) {
      expect(snapshot).toContain(`.${policy} `);
    }
    expect(snapshot).toMatch(/^grant-columna clubs\.name anon SELECT$/m);
  });

  it("no conserva permisos de anon ni políticas abiertas en las tres tablas", async () => {
    const database = await migratedDatabase();

    const snapshot = await database.snapshot();

    const openings = snapshot
      .split("\n")
      .filter((line) =>
        /^(grant|grant-columna|policy) (clubs|club_sign_in_texts|club_social_links)[ .]/.test(
          line,
        ),
      )
      .filter((line) => / anon |using=true/.test(line));
    expect(openings).toEqual([]);
    for (const policy of RETIRED_POLICIES) {
      expect(snapshot).not.toContain(`.${policy} `);
    }
  });

  it("deja el mismo esquema al aplicarse dos veces", async () => {
    // Producción reaplica el histórico entero en cada merge, y las migraciones
    // viejas vuelven a abrir la lectura antes de que esta la cierre.
    const database = await migratedDatabase();
    const afterFirst = await database.snapshot();

    const second = await applyRepositoryMigrations(database);

    expect(second.code, second.stderr).toBe(0);
    expect(afterFirst).toMatch(/^policy clubs\.clubs_select_own_club /m);
    expect(await database.snapshot()).toBe(afterFirst);
  });
});
