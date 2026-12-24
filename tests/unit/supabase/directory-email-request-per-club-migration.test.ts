import { describe, expect, it } from "vitest";
import {
  type TemporaryDatabase,
  applyRepositoryMigrations,
  databaseBeforeMigration,
  describeConPostgres,
  migratedDatabase,
} from "../../support/postgres";

/**
 * `0098_directory_email_request_per_club.sql` contra un Postgres desechable
 * (#33, RF-3 del PRD de V1). El `requestId` de un envío del directorio es de
 * su club: el mismo id en otro club es otro envío, y no responde como un
 * duplicado.
 */

const THIS_TICKETS_MIGRATION = "0098";
const LIMIT = 50;
/** Los límites de la reserva. Desde `0099` son dos, el del club y el de toda
 * la plataforma (#34); antes era uno solo. */
const LIMITS_SINCE_0099 = `${LIMIT}, ${LIMIT}`;
const LIMIT_BEFORE_0099 = `${LIMIT}`;
const WINDOW = "now() - interval '24 hours'";
const REQUEST_ID = "7e7e7e7e-0000-4000-8000-000000000033";

type Clubs = {
  readonly database: TemporaryDatabase;
  readonly clubA: string;
  readonly clubB: string;
  readonly senderId: string;
};

async function seedClubs(database: TemporaryDatabase): Promise<Clubs> {
  return {
    database,
    clubA: await database.query(
      "select id from public.clubs where slug = 'victoria-seadragons'",
    ),
    clubB: await database.query(
      `insert into public.clubs (slug, name) values ('otro-club', 'Otro club')
       returning id`,
    ),
    senderId: await database.query(
      "insert into auth.users (id) values (gen_random_uuid()) returning id",
    ),
  };
}

async function reserveOutcome(
  clubs: Clubs,
  clubId: string,
  limits: string = LIMITS_SINCE_0099,
): Promise<string> {
  const json = await clubs.database.query(
    `select public.reserve_directory_email_quota(
       '${clubId}', '${clubs.senderId}', '${REQUEST_ID}', 1, ${limits}, ${WINDOW})::text`,
  );
  return (JSON.parse(json) as { outcome: string }).outcome;
}

function countSends(database: TemporaryDatabase): Promise<string> {
  return database.query("select count(*) from public.directory_email_sends");
}

describeConPostgres(
  "el requestId de un envío del directorio es de su club",
  () => {
    describe("reservar", () => {
      it("el mismo requestId en otro club se reserva como uno nuevo", async () => {
        const clubs = await seedClubs(await migratedDatabase());
        await reserveOutcome(clubs, clubs.clubB);

        const outcome = await reserveOutcome(clubs, clubs.clubA);

        expect(outcome).toBe("reserved");
      });

      it("el mismo requestId repetido en cada club es un duplicado en los dos", async () => {
        const clubs = await seedClubs(await migratedDatabase());
        await reserveOutcome(clubs, clubs.clubA);
        await reserveOutcome(clubs, clubs.clubB);

        const repeated = [
          await reserveOutcome(clubs, clubs.clubA),
          await reserveOutcome(clubs, clubs.clubB),
        ];

        expect(repeated).toEqual(["duplicate", "duplicate"]);
        await expect(countSends(clubs.database)).resolves.toBe("2");
      });

      it("dos reservas a la vez con el mismo requestId en el mismo club reservan una sola", async () => {
        const clubs = await seedClubs(await migratedDatabase());

        const outcomes = await Promise.all([
          reserveOutcome(clubs, clubs.clubA),
          reserveOutcome(clubs, clubs.clubA),
        ]);

        expect(outcomes.sort()).toEqual(["duplicate", "reserved"]);
        await expect(countSends(clubs.database)).resolves.toBe("1");
      });
    });

    describe("la tabla", () => {
      function insertSend(clubs: Clubs, clubId: string) {
        return clubs.database.attempt(
          `insert into public.directory_email_sends
           (club_id, sender_id, request_id, reserved_count)
         values ('${clubId}', '${clubs.senderId}', '${REQUEST_ID}', 1)`,
        );
      }

      it("acepta el mismo request_id en dos clubes", async () => {
        const clubs = await seedClubs(await migratedDatabase());
        await insertSend(clubs, clubs.clubA);

        const inOtherClub = await insertSend(clubs, clubs.clubB);

        expect(inOtherClub.code, inOtherClub.stderr).toBe(0);
      });

      it("rechaza el mismo request_id dos veces en el mismo club", async () => {
        const clubs = await seedClubs(await migratedDatabase());
        await insertSend(clubs, clubs.clubA);

        const again = await insertSend(clubs, clubs.clubA);

        expect(again.code).not.toBe(0);
        expect(again.stderr).toContain("duplicate key");
      });
    });

    describe("aplicarla", () => {
      it("conserva los envíos que ya había y sigue viéndolos como duplicados", async () => {
        const database = await databaseBeforeMigration(THIS_TICKETS_MIGRATION);
        const clubs = await seedClubs(database);
        await reserveOutcome(clubs, clubs.clubA, LIMIT_BEFORE_0099);

        const applied = await applyRepositoryMigrations(database);

        expect(applied.code, applied.stderr).toBe(0);
        await expect(countSends(database)).resolves.toBe("1");
        await expect(reserveOutcome(clubs, clubs.clubA)).resolves.toBe(
          "duplicate",
        );
      });

      it("aplicarla dos veces sobre una base con filas no falla ni las toca", async () => {
        const clubs = await seedClubs(await migratedDatabase());
        await reserveOutcome(clubs, clubs.clubA);
        await reserveOutcome(clubs, clubs.clubB);

        const again = await applyRepositoryMigrations(clubs.database);

        expect(again.code, again.stderr).toBe(0);
        await expect(countSends(clubs.database)).resolves.toBe("2");
        await expect(reserveOutcome(clubs, clubs.clubB)).resolves.toBe(
          "duplicate",
        );
      });
    });
  },
);
