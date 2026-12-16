// @vitest-environment node
import { describe, expect, it } from "vitest";
import { createServiceRoleClient } from "@/lib/supabase/service-client";
import { readClubTables } from "../support/club-tables";
import { createAppClient } from "../support/two-clubs-app-client";
import { describeWithTwoClubs } from "../support/two-clubs-context";
import {
  countClubRows,
  deleteStaleTestClubs,
  listClubFiles,
  seedTwoClubs,
  testClubSlug,
} from "../support/two-clubs";
import { CLUB_MEMBERS } from "../support/two-clubs-dataset";
import { createTwoClubsDependencies } from "../support/two-clubs-dependencies";
import { createRunId } from "../support/test-member-pool";

/** Siembra y borra otros dos clubes enteros: son cientos de viajes a la base. */
const SECOND_RUN_TIMEOUT_MS = 180_000;
const SEEDED_CLUB_SLUG = "victoria-seadragons";
const THREE_HOURS_MS = 3 * 60 * 60 * 1000;

/** Dónde tiene cada tabla un texto que alguien llega a leer. */
const VISIBLE_TEXTS: Readonly<Record<string, readonly string[]>> = {
  club_position_names: ["name"],
  club_sign_in_texts: ["welcome", "tagline"],
  club_social_links: ["url"],
  evaluation_categories: ["name"],
  event_series: ["title", "location", "notes"],
  events: ["title", "location", "notes"],
  groups: ["name"],
  members: ["full_name"],
  news_post_attachments: ["file_name"],
  news_posts: ["title", "body"],
  payments: ["description"],
  role_requests: ["justification"],
  team_splits: ["team_a_name", "team_b_name"],
  training_cycle_weeks: ["note"],
  training_cycles: ["name", "event_name"],
  training_exercises: ["name"],
  training_marks: ["name"],
  training_routine_items: ["note"],
  training_routines: ["name"],
};

/** Los miembros son cinco en cada club: los fija el criterio de los roles. */
const TABLES_WITH_EQUAL_COUNTS: readonly string[] = ["members"];

const client = () => createServiceRoleClient(process.env);

async function findClubId(slug: string): Promise<string | null> {
  const { data, error } = await client()
    .from("clubs")
    .select("id")
    .eq("slug", slug)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data === null ? null : (data.id as string);
}

async function countSeededClub(): Promise<Readonly<Record<string, number>>> {
  const id = await findClubId(SEEDED_CLUB_SLUG);
  if (id === null) throw new Error(`no existe el club ${SEEDED_CLUB_SLUG}`);
  return countClubRows(client(), id);
}

describeWithTwoClubs("dos clubes de prueba", ({ clubs }) => {
  it.each(["a", "b"] as const)(
    "el club %s existe, con el slug de esta corrida",
    async (key) => {
      const club = clubs[key];

      expect(club.slug).toBe(testClubSlug(clubs.runId, key));
      expect(await findClubId(club.slug)).toBe(club.id);
    },
  );

  it.each(["a", "b"] as const)(
    "el club %s tiene un miembro activo de cada rol y uno inactivo",
    async (key) => {
      const { data, error } = await client()
        .from("members")
        .select("role, account_status")
        .eq("club_id", clubs[key].id);

      expect(error).toBeNull();
      const active = data!.filter((row) => row.account_status === "active");
      expect(active.map((row) => row.role as string).sort()).toEqual([
        "Admin",
        "Coach",
        "Committee",
        "Player",
      ]);
      expect(
        data!.filter((row) => row.account_status === "inactive"),
      ).toHaveLength(1);
    },
  );

  it("usa diez identidades distintas", () => {
    const ids = [clubs.a, clubs.b].flatMap((club) =>
      Object.values(club.members).map((member) => member.userId),
    );

    expect(new Set(ids).size).toBe(10);
  });

  it.each(
    Object.entries(VISIBLE_TEXTS).flatMap(([table, columns]) =>
      columns.map((column) => ({ table, column })),
    ),
  )(
    "cada texto de B en $table ($column) lleva su marcador",
    async ({ table, column }) => {
      const { data, error } = await client()
        .from(table)
        .select(column)
        .eq("club_id", clubs.b.id);

      expect(error).toBeNull();
      const texts = (data as unknown as Record<string, unknown>[])
        .map((row) => row[column])
        .filter((text) => text !== null);
      expect(texts).not.toEqual([]);
      for (const text of texts) {
        expect(text).toContain(clubs.b.marker);
      }
    },
  );

  it.each(["name", "registration_name", "team_a_name", "team_b_name"])(
    "el texto %s del club B lleva su marcador",
    async (column) => {
      const { data, error } = await client()
        .from("clubs")
        .select(column)
        .eq("id", clubs.b.id)
        .single();

      expect(error).toBeNull();
      expect(JSON.stringify(data)).toContain(clubs.b.marker);
    },
  );

  it("cada aviso de B lleva su marcador en los datos", async () => {
    const { data, error } = await client()
      .from("notifications")
      .select("data")
      .eq("club_id", clubs.b.id);

    expect(error).toBeNull();
    expect(data).not.toEqual([]);
    for (const row of data!) {
      expect(JSON.stringify(row)).toContain(clubs.b.marker);
    }
  });

  it("nada de A lleva el marcador de B", () => {
    expect(JSON.stringify(clubs.a)).not.toContain(clubs.b.marker);
  });
});

describeWithTwoClubs(
  "cobertura de la siembra",
  ({ rowCounts, unseededTables }) => {
    const seededTables = readClubTables().filter(
      (table) => !unseededTables.includes(table),
    );

    it.each(seededTables)("%s tiene filas de A y de B", (table) => {
      const hint = `la tabla ${table} se queda sin sembrar: añádela a tests/support/two-clubs-dataset.ts`;

      expect(rowCounts.a[table], hint).toBeGreaterThan(0);
      expect(rowCounts.b[table], hint).toBeGreaterThan(0);
    });

    it.each(
      seededTables.filter((table) => !TABLES_WITH_EQUAL_COUNTS.includes(table)),
    )("%s tiene cantidades distintas en A y en B", (table) => {
      expect(rowCounts.a[table]).not.toBe(rowCounts.b[table]);
    });
  },
);

describeWithTwoClubs("sesión de un miembro", ({ clubs, appUrl }) => {
  it("el Admin de A recibe 200 en un endpoint con sesión, con los socios de A", async () => {
    const asAdmin = createAppClient(appUrl, clubs.a.members.admin.cookieHeader);

    const response = await asAdmin("/api/v1/members");

    expect(response.status).toBe(200);
    expect(await response.text()).toContain(clubs.a.marker);
  });

  it("un cliente sin sesión recibe 401", async () => {
    const response = await createAppClient(appUrl, null)("/api/v1/members");

    expect(response.status).toBe(401);
  });

  // El 403 lo da la matriz por rol de `src/proxy.ts`: es la prueba de que la
  // petición pasa por la frontera y no llega directa al handler.
  it("la frontera niega a la Player de A lo que es sólo de Admin", async () => {
    const asPlayer = createAppClient(
      appUrl,
      clubs.a.members.player.cookieHeader,
    );

    expect((await asPlayer("/api/v1/members")).status).toBe(403);
  });

  it("todos los miembros tienen su propia sesión", () => {
    const cookies = [clubs.a, clubs.b].flatMap((club) =>
      CLUB_MEMBERS.map(({ key }) => club.members[key].cookieHeader),
    );

    expect(new Set(cookies).size).toBe(10);
  });
});

describeWithTwoClubs("limpieza", ({ clubs }) => {
  it(
    "otra corrida a la vez siembra y borra lo suyo sin tocar ni estos clubes ni el sembrado",
    async () => {
      // Se cuenta aquí y no al sembrar: otros archivos gastan cupo de correos
      // del club A, y esas filas no se pueden borrar (#31).
      const countOwnClubs = () =>
        Promise.all(
          [clubs.a, clubs.b].map((club) => countClubRows(client(), club.id)),
        );
      const before = await countSeededClub();
      const ownBefore = await countOwnClubs();
      const other = await seedTwoClubs(
        createTwoClubsDependencies(process.env, createRunId()),
      );
      const otherClubs = [other.clubs.a, other.clubs.b];
      const ownUsers = [clubs.a, clubs.b].flatMap((club) =>
        Object.values(club.members).map((member) => member.userId),
      );
      const otherUsers = otherClubs.flatMap((club) =>
        Object.values(club.members).map((member) => member.userId),
      );

      expect(await other.remove()).toBeNull();

      expect(otherUsers.filter((id) => ownUsers.includes(id))).toEqual([]);
      for (const club of otherClubs) {
        const left = await countClubRows(client(), club.id);
        expect(Object.values(left).every((count) => count === 0)).toBe(true);
        expect(await listClubFiles(client(), club.id)).toEqual([]);
        expect(await findClubId(club.slug)).toBeNull();
      }
      expect(await countSeededClub()).toEqual(before);
      expect(await countOwnClubs()).toEqual(ownBefore);
    },
    SECOND_RUN_TIMEOUT_MS,
  );

  it("borra un club de una corrida que murió hace tres horas, y no los de ésta", async () => {
    const slug = testClubSlug(createRunId(), "a");
    const { error } = await client()
      .from("clubs")
      .insert({
        slug,
        name: "Club de una corrida muerta",
        created_at: new Date(Date.now() - THREE_HOURS_MS).toISOString(),
      });
    expect(error).toBeNull();

    await deleteStaleTestClubs(
      createTwoClubsDependencies(process.env, createRunId()),
    );

    expect(await findClubId(slug)).toBeNull();
    expect(await findClubId(clubs.a.slug)).toBe(clubs.a.id);
    expect(await findClubId(clubs.b.slug)).toBe(clubs.b.id);
  });
});

describe("las tablas con club_id", () => {
  it("salen del esquema esperado, no de una lista a mano", () => {
    expect(readClubTables()).toContain("members");
    expect(readClubTables()).not.toContain("clubs");
  });
});
