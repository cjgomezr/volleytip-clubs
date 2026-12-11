import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readClubTables } from "../../support/club-tables";
import {
  createFakeSupabase,
  type FakeSupabase,
} from "../../support/fake-supabase";
import {
  createTestMemberPool,
  type StoredLease,
} from "../../support/test-member-pool";
import {
  deleteStaleTestClubs,
  seedTwoClubs,
  type TwoClubsDependencies,
} from "../../support/two-clubs";
import { SEED_ORDER } from "../../support/two-clubs-dataset";

const NOW = new Date("2026-12-11T10:00:00.000Z");
const HOUR_MS = 60 * 60 * 1000;
const RUN_ID = "1a2b3c4d";

function hoursAgo(hours: number): string {
  return new Date(NOW.getTime() - hours * HOUR_MS).toISOString();
}

type Harness = {
  readonly deps: TwoClubsDependencies;
  readonly supabase: FakeSupabase;
  readonly leases: Map<string, StoredLease>;
  readonly createUser: ReturnType<typeof vi.fn>;
  readonly deleteDirectoryEmailSends: ReturnType<typeof vi.fn>;
};

function createHarness(
  supabase: FakeSupabase = createFakeSupabase({ now: NOW }),
): Harness {
  const leases = new Map<string, StoredLease>();
  const users = new Map<string, string>();
  const createUser = vi.fn(async (email: string) => {
    const id = `user-${users.size + 1}`;
    users.set(email, id);
    return id;
  });
  const deleteDirectoryEmailSends = vi.fn(
    async (clubIds: readonly string[]) => {
      supabase.deleteRows("directory_email_sends", (row) =>
        clubIds.includes(row.club_id as string),
      );
    },
  );
  const deps: TwoClubsDependencies = {
    client: supabase.client,
    pool: createTestMemberPool({
      leases: {
        list: async (namespace) =>
          [...leases.entries()]
            .filter(([key]) => key.startsWith(`${namespace}/`))
            .map(([key, lease]) => ({ key, leasedAt: lease.leasedAt })),
        claim: async (key, lease) => {
          if (leases.has(key)) return false;
          leases.set(key, lease);
          return true;
        },
        release: async (key) => {
          leases.delete(key);
        },
      },
      identities: {
        findUserId: async (email) => users.get(email) ?? null,
        createUser,
        setPassword: async () => true,
      },
      resetMember: async (userId) => {
        supabase.deleteRows("members", (row) => row.user_id === userId);
        const photos = supabase.client.storage.from("member-photos");
        const { data } = await photos.list(userId);
        await photos.remove(
          (data ?? []).map((file) => `${userId}/${file.name}`),
        );
      },
      runId: RUN_ID,
      now: () => NOW,
      createPassword: () => "una-contraseña",
    }),
    runId: RUN_ID,
    now: () => NOW,
    openSession: async (member) => `sesion=${member.id}`,
    directoryEmailSends: { remove: deleteDirectoryEmailSends },
  };
  return { deps, supabase, leases, createUser, deleteDirectoryEmailSends };
}

function seedStrangeClub(
  supabase: FakeSupabase,
  club: { readonly slug: string; readonly createdAt: string },
): void {
  const id = `id-${club.slug}`;
  supabase.insertRow("clubs", {
    id,
    slug: club.slug,
    name: club.slug,
    created_at: club.createdAt,
  });
  supabase.insertRow("groups", { id: `g-${id}`, club_id: id, name: "Grupo" });
}

function slugs(supabase: FakeSupabase): readonly unknown[] {
  return supabase.rows("clubs").map((row) => row.slug);
}

describe("la siembra de los dos clubes", () => {
  it("pone el identificador de la corrida en los dos slugs", async () => {
    const { deps, supabase } = createHarness();

    await seedTwoClubs(deps);

    expect(slugs(supabase)).toEqual([
      `isolation-${RUN_ID}-a`,
      `isolation-${RUN_ID}-b`,
    ]);
  });

  it("no crea ninguna identidad nueva en la segunda corrida", async () => {
    const { deps, createUser } = createHarness();

    await (await seedTwoClubs(deps)).remove();
    await (await seedTwoClubs({ ...deps, runId: "5e6f7a8b" })).remove();

    expect(createUser).toHaveBeenCalledTimes(10);
  });

  it("reparte identidades distintas a dos corridas a la vez", async () => {
    const { deps } = createHarness();

    const [first, second] = await Promise.all([
      seedTwoClubs(deps),
      seedTwoClubs({ ...deps, runId: "5e6f7a8b" }),
    ]);

    const ids = [first, second].flatMap(({ clubs }) =>
      [clubs.a, clubs.b].flatMap((club) =>
        Object.values(club.members).map((member) => member.userId),
      ),
    );
    expect(new Set(ids).size).toBe(20);
  });

  it("no siembra directory_email_sends si no hay forma de borrarla", async () => {
    const { deps, supabase } = createHarness();

    await seedTwoClubs({ ...deps, directoryEmailSends: null });

    expect(supabase.rows("directory_email_sends")).toEqual([]);
  });

  it("siembra cada tabla con club_id del esquema", () => {
    expect([...SEED_ORDER].sort()).toEqual([...readClubTables()].sort());
  });
});

describe("la limpieza", () => {
  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("borra los dos clubes, sus filas y sus archivos, y suelta las plazas", async () => {
    const { deps, supabase, leases } = createHarness();
    const seeded = await seedTwoClubs(deps);

    expect(await seeded.remove()).toBeNull();

    expect(supabase.everyRow()).toEqual([]);
    expect(supabase.files()).toEqual([]);
    expect(leases.size).toBe(0);
  });

  it("corre aunque la siembra falle a mitad, y deja ver el fallo de la siembra", async () => {
    const supabase = createFakeSupabase({ now: NOW });
    supabase.failInsertsInto("news_posts", "se cayó la siembra");
    const { deps, leases } = createHarness(supabase);

    await expect(seedTwoClubs(deps)).rejects.toThrow(/se cayó la siembra/);

    expect(supabase.everyRow()).toEqual([]);
    expect(leases.size).toBe(0);
  });

  it("suelta las plazas arrendadas si falla a mitad de abrir las sesiones", async () => {
    const { deps, supabase, leases } = createHarness();
    const openSession = vi
      .fn<TwoClubsDependencies["openSession"]>()
      .mockResolvedValueOnce("sesion=1")
      .mockRejectedValue(new Error("Auth no contesta"));

    await expect(seedTwoClubs({ ...deps, openSession })).rejects.toThrow(
      /Auth no contesta/,
    );

    expect(supabase.everyRow()).toEqual([]);
    expect(leases.size).toBe(0);
  });

  it("dice qué no pudo borrar, y borra lo demás", async () => {
    const { deps, supabase, leases } = createHarness();
    const seeded = await seedTwoClubs(deps);
    supabase.failDeletesFrom("groups", "permiso denegado");

    expect(await seeded.remove()).toContain("groups");

    expect(supabase.rows("events")).toEqual([]);
    expect(leases.size).toBe(0);
  });

  it("borra un club de prueba de hace más de dos horas con sus filas", async () => {
    const { deps, supabase } = createHarness();
    seedStrangeClub(supabase, {
      slug: "isolation-deadbeef-b",
      createdAt: hoursAgo(2.1),
    });

    await deleteStaleTestClubs(deps);

    expect(supabase.everyRow()).toEqual([]);
  });

  it("no toca un club reciente de otra corrida", async () => {
    const { deps, supabase } = createHarness();
    seedStrangeClub(supabase, {
      slug: "isolation-deadbeef-b",
      createdAt: hoursAgo(1.9),
    });

    await deleteStaleTestClubs(deps);

    expect(slugs(supabase)).toEqual(["isolation-deadbeef-b"]);
  });

  it.each(["victoria-seadragons", "isolation-club", "isolation-deadbeef-c"])(
    "no toca nunca %s, por viejo que sea",
    async (slug) => {
      const { deps, supabase } = createHarness();
      seedStrangeClub(supabase, { slug, createdAt: hoursAgo(1_000) });

      await deleteStaleTestClubs(deps);

      expect(slugs(supabase)).toEqual([slug]);
    },
  );

  it("falla si no puede borrar un club viejo", async () => {
    const { deps, supabase } = createHarness();
    seedStrangeClub(supabase, {
      slug: "isolation-deadbeef-a",
      createdAt: hoursAgo(3),
    });
    supabase.failDeletesFrom("groups", "permiso denegado");

    await expect(deleteStaleTestClubs(deps)).rejects.toThrow(/groups/);
  });
});
