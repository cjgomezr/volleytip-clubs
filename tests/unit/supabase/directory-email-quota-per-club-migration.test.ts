import { describe, expect, it } from "vitest";
import {
  type TemporaryDatabase,
  applyRepositoryMigrations,
  databaseBeforeMigration,
  describeConPostgres,
  migratedDatabase,
} from "../../support/postgres";

/**
 * `0099_directory_email_quota_per_club.sql` contra un Postgres desechable
 * (#34, RF-2 del PRD de V1). Cada club gasta y ve su propio cupo de correos
 * del directorio. Por encima queda un tope de toda la plataforma, que corta
 * sin dar ninguna cifra.
 */

const THIS_TICKETS_MIGRATION = "0099";
const WINDOW = "now() - interval '24 hours'";
/** A propósito distintos, y el tope mayor que el cupo: así se ve cuál corta. */
const CLUB_LIMIT = 5;
const PLATFORM_LIMIT = 8;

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

type Limits = { readonly club: number; readonly platform: number };

const LIMITS: Limits = { club: CLUB_LIMIT, platform: PLATFORM_LIMIT };

async function reserve(
  clubs: Clubs,
  reservation: {
    readonly clubId: string;
    readonly count: number;
    readonly limits?: Limits;
  },
): Promise<Record<string, unknown>> {
  const limits = reservation.limits ?? LIMITS;
  const json = await clubs.database.query(
    `select public.reserve_directory_email_quota(
       '${reservation.clubId}', '${clubs.senderId}', gen_random_uuid(),
       ${reservation.count}, ${limits.club}, ${limits.platform}, ${WINDOW})::text`,
  );
  return JSON.parse(json) as Record<string, unknown>;
}

function sentBy(clubs: Clubs, clubId: string): Promise<string> {
  return clubs.database.query(
    `select public.count_club_directory_emails_since('${clubId}', ${WINDOW})`,
  );
}

function countSends(database: TemporaryDatabase): Promise<string> {
  return database.query("select count(*) from public.directory_email_sends");
}

describeConPostgres("el cupo de correos del directorio es de cada club", () => {
  describe("contar", () => {
    it("cuenta sólo los correos del club por el que se pregunta", async () => {
      const clubs = await seedClubs(await migratedDatabase());
      await reserve(clubs, { clubId: clubs.clubB, count: 3 });

      await expect(sentBy(clubs, clubs.clubA)).resolves.toBe("0");
      await expect(sentBy(clubs, clubs.clubB)).resolves.toBe("3");
    });

    it("cuenta lo que salió de verdad una vez apuntado", async () => {
      const clubs = await seedClubs(await migratedDatabase());
      const reserved = await reserve(clubs, { clubId: clubs.clubA, count: 4 });
      await clubs.database.query(
        `update public.directory_email_sends set sent_count = 1
          where id = '${String(reserved.send_id)}'`,
      );

      await expect(sentBy(clubs, clubs.clubA)).resolves.toBe("1");
    });

    it("no cuenta los envíos de antes de la ventana", async () => {
      const clubs = await seedClubs(await migratedDatabase());
      await reserve(clubs, { clubId: clubs.clubA, count: 2 });
      await clubs.database.query(
        `update public.directory_email_sends
            set created_at = now() - interval '25 hours'`,
      );

      await expect(sentBy(clubs, clubs.clubA)).resolves.toBe("0");
    });
  });

  describe("reservar", () => {
    it("el club que gastó su cupo entero no deja sin sitio a otro", async () => {
      const clubs = await seedClubs(await migratedDatabase());
      await reserve(clubs, { clubId: clubs.clubB, count: CLUB_LIMIT });

      const outcome = await reserve(clubs, { clubId: clubs.clubA, count: 1 });

      expect(outcome).toMatchObject({ outcome: "reserved" });
    });

    it("al club que gastó su cupo le dice que no cabe y cuánto le queda a él", async () => {
      const clubs = await seedClubs(await migratedDatabase());
      await reserve(clubs, { clubId: clubs.clubB, count: 2 });
      await reserve(clubs, { clubId: clubs.clubA, count: 3 });

      const outcome = await reserve(clubs, { clubId: clubs.clubA, count: 3 });

      expect(outcome).toEqual({
        outcome: "exceeded",
        remaining: CLUB_LIMIT - 3,
      });
      await expect(countSends(clubs.database)).resolves.toBe("2");
    });

    it("con el tope general lleno no reserva nada ni da ninguna cifra", async () => {
      const clubs = await seedClubs(await migratedDatabase());
      await reserve(clubs, { clubId: clubs.clubB, count: CLUB_LIMIT });
      await reserve(clubs, { clubId: clubs.clubA, count: 2 });

      const outcome = await reserve(clubs, { clubId: clubs.clubA, count: 2 });

      expect(outcome).toEqual({ outcome: "platform_exhausted" });
      await expect(countSends(clubs.database)).resolves.toBe("2");
      await expect(sentBy(clubs, clubs.clubA)).resolves.toBe("2");
    });

    it("deja entrar justo hasta el tope general", async () => {
      const clubs = await seedClubs(await migratedDatabase());
      await reserve(clubs, { clubId: clubs.clubB, count: CLUB_LIMIT });

      const outcome = await reserve(clubs, {
        clubId: clubs.clubA,
        count: PLATFORM_LIMIT - CLUB_LIMIT,
      });

      expect(outcome).toMatchObject({ outcome: "reserved" });
    });

    it("si no caben ni en el cupo del club ni en el tope, contesta por el cupo del club", async () => {
      const clubs = await seedClubs(await migratedDatabase());
      const limits = { club: 3, platform: 3 };
      await reserve(clubs, { clubId: clubs.clubA, count: 3, limits });

      const outcome = await reserve(clubs, {
        clubId: clubs.clubA,
        count: 1,
        limits,
      });

      expect(outcome).toEqual({ outcome: "exceeded", remaining: 0 });
    });

    it("dos clubes que piden a la vez la última plaza del tope general: sólo entra uno", async () => {
      const clubs = await seedClubs(await migratedDatabase());
      const limits = { club: CLUB_LIMIT, platform: 1 };

      const outcomes = await Promise.all([
        reserve(clubs, { clubId: clubs.clubA, count: 1, limits }),
        reserve(clubs, { clubId: clubs.clubB, count: 1, limits }),
      ]);

      expect(outcomes.map((outcome) => outcome.outcome).sort()).toEqual([
        "platform_exhausted",
        "reserved",
      ]);
      await expect(countSends(clubs.database)).resolves.toBe("1");
    });
  });

  describe("quién llega", () => {
    it.each(["anon", "authenticated"])(
      "%s no puede contar los correos de un club",
      async (role) => {
        const clubs = await seedClubs(await migratedDatabase());

        const result = await clubs.database.attempt(
          `set role ${role};
           select public.count_club_directory_emails_since(
             '${clubs.clubA}', ${WINDOW});`,
        );

        expect(result.code).not.toBe(0);
        expect(result.stderr).toContain("permission denied");
      },
    );

    it.each(["anon", "authenticated"])(
      "%s no puede reservar cupo",
      async (role) => {
        const clubs = await seedClubs(await migratedDatabase());

        const result = await clubs.database.attempt(
          `set role ${role};
           select public.reserve_directory_email_quota(
             '${clubs.clubA}', '${clubs.senderId}', gen_random_uuid(), 1,
             ${CLUB_LIMIT}, ${PLATFORM_LIMIT}, ${WINDOW});`,
        );

        expect(result.code).not.toBe(0);
        expect(result.stderr).toContain("permission denied");
      },
    );

    it("no queda ninguna reserva que cuente un solo límite", async () => {
      const database = await migratedDatabase();

      const signatures = await database.query(
        `select string_agg(pg_get_function_identity_arguments(p.oid), ' | ')
           from pg_proc p
          where p.pronamespace = 'public'::regnamespace
            and p.proname = 'reserve_directory_email_quota'`,
      );

      expect(signatures).toBe(
        "target_club_id uuid, sender_user_id uuid, send_request_id uuid, " +
          "recipient_count integer, club_limit integer, " +
          "platform_limit integer, window_start timestamp with time zone",
      );
    });
  });

  describe("aplicarla", () => {
    const SINGLE_LIMIT_BEFORE = 50;

    /** La reserva de antes de esta migración, con un solo límite. */
    function reserveBefore(clubs: Clubs, clubId: string, count: number) {
      return clubs.database.query(
        `select public.reserve_directory_email_quota(
           '${clubId}', '${clubs.senderId}', gen_random_uuid(), ${count},
           ${SINGLE_LIMIT_BEFORE}, ${WINDOW})`,
      );
    }

    it("reparte entre sus clubes los envíos que ya había", async () => {
      const clubs = await seedClubs(
        await databaseBeforeMigration(THIS_TICKETS_MIGRATION),
      );
      await reserveBefore(clubs, clubs.clubA, 4);
      await reserveBefore(clubs, clubs.clubB, 6);

      const applied = await applyRepositoryMigrations(clubs.database);

      expect(applied.code, applied.stderr).toBe(0);
      await expect(sentBy(clubs, clubs.clubA)).resolves.toBe("4");
      await expect(sentBy(clubs, clubs.clubB)).resolves.toBe("6");
    });

    it("aplicarla dos veces sobre una base con filas no falla ni las toca", async () => {
      const clubs = await seedClubs(await migratedDatabase());
      await reserve(clubs, { clubId: clubs.clubA, count: 2 });
      await reserve(clubs, { clubId: clubs.clubB, count: 3 });

      const again = await applyRepositoryMigrations(clubs.database);

      expect(again.code, again.stderr).toBe(0);
      await expect(sentBy(clubs, clubs.clubA)).resolves.toBe("2");
      await expect(sentBy(clubs, clubs.clubB)).resolves.toBe("3");
    });
  });
});
