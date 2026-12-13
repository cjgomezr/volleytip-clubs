import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import {
  RLS_NETWORK_TEST_TIMEOUT_MS,
  type RlsClient,
  type ServiceRoleClient,
  type TestUser,
  assertDenied,
  createRlsClient,
  createServiceRoleTestClient,
  describeRls,
  withSeededRows,
  withTestUser,
} from "../support/rls";

/**
 * La lista de clubes no es pública (#19, RF-7 y D4 del PRD de V1). Sin sesión
 * no se lee ninguna de las tres tablas de la marca, y un miembro sólo ve las
 * filas de su club aunque en la base haya más.
 */

type SeededClub = { readonly id: string; readonly slug: string };
type TwoClubs = { readonly own: SeededClub; readonly other: SeededClub };

/** Cada tabla con la columna que dice de qué club es la fila. */
const PRIVATE_TABLES = [
  ["clubs", "id"],
  ["club_sign_in_texts", "club_id"],
  ["club_social_links", "club_id"],
] as const;

const BRAND_COLUMNS = ["name", "initials", "accent_color", "logo_path"];

function toSeededClub(row: Record<string, unknown> | undefined): SeededClub {
  return { id: String(row?.id), slug: String(row?.slug) };
}

async function insertRows(
  serviceClient: ServiceRoleClient,
  table: string,
  rows: readonly Record<string, unknown>[],
): Promise<void> {
  const { error } = await serviceClient.client.from(table).insert(rows);
  if (error) {
    throw new Error(`No se pudo sembrar ${table}: ${error.message}`);
  }
}

/** Dos clubes desechables con un texto de entrada y una red cada uno. Los
 * textos y las redes se van en cascada con su club. */
function withTwoClubs(
  serviceClient: ServiceRoleClient,
  run: (clubs: TwoClubs) => Promise<void>,
): Promise<void> {
  return withSeededRows(
    serviceClient,
    "clubs",
    [
      { slug: `privado-a-${randomUUID()}`, name: "Club propio" },
      { slug: `privado-b-${randomUUID()}`, name: "Club ajeno" },
    ],
    async (rows) => {
      const clubs = {
        own: toSeededClub(rows[0]),
        other: toSeededClub(rows[1]),
      };
      const clubIds = [clubs.own.id, clubs.other.id];
      await insertRows(
        serviceClient,
        "club_sign_in_texts",
        clubIds.map((id) => ({ club_id: id, locale: "es", tagline: "Hola" })),
      );
      await insertRows(
        serviceClient,
        "club_social_links",
        clubIds.map((id) => ({
          club_id: id,
          network: "website",
          url: "https://club.example",
        })),
      );
      await run(clubs);
    },
  );
}

function signIn(user: TestUser): Promise<RlsClient> {
  return createRlsClient(
    { role: "authenticated", email: user.email, password: user.password },
    process.env,
  );
}

/** Los dos clubes y la sesión de un miembro del primero. */
function withMemberOfOwnClub(
  run: (member: RlsClient, clubs: TwoClubs) => Promise<void>,
): Promise<void> {
  const serviceClient = createServiceRoleTestClient(process.env);
  return withTestUser(serviceClient, (user) =>
    withTwoClubs(serviceClient, (clubs) =>
      withSeededRows(
        serviceClient,
        "members",
        [
          {
            club_id: clubs.own.id,
            user_id: user.id,
            full_name: "Petra Player",
            email: user.email,
            account_status: "active",
            role: "Player",
          },
        ],
        async () => run(await signIn(user), clubs),
      ),
    ),
  );
}

describeRls("clubs sin sesión", () => {
  it.each(PRIVATE_TABLES)(
    "rechaza la lectura de %s con un error de permiso",
    async (table, column) => {
      const serviceClient = createServiceRoleTestClient(process.env);

      await withTwoClubs(serviceClient, async () => {
        const anonymous = await createRlsClient({ role: "anon" }, process.env);

        const { data, error } = await anonymous.client
          .from(table)
          .select(column);

        expect(data).toBeNull();
        expect(error?.message).toContain(
          `permission denied for table ${table}`,
        );
      });
    },
    RLS_NETWORK_TEST_TIMEOUT_MS,
  );

  it.each(BRAND_COLUMNS)(
    "rechaza la lectura de la columna clubs.%s, que antes era pública",
    async (column) => {
      const anonymous = await createRlsClient({ role: "anon" }, process.env);

      const { data, error } = await anonymous.client
        .from("clubs")
        .select(column);

      expect(data).toBeNull();
      expect(error?.message).toContain("permission denied for table clubs");
    },
    RLS_NETWORK_TEST_TIMEOUT_MS,
  );
});

describeRls("clubs con sesión", () => {
  it(
    "deja a un miembro leer en las tres tablas sólo las filas de su club",
    async () => {
      await withMemberOfOwnClub(async (member, clubs) => {
        for (const [table, column] of PRIVATE_TABLES) {
          const { data, error } = await member.client
            .from(table)
            .select(`clubId:${column}`);

          expect(error, table).toBeNull();
          expect(data, table).toEqual([{ clubId: clubs.own.id }]);
        }
      });
    },
    RLS_NETWORK_TEST_TIMEOUT_MS,
  );

  it(
    "no devuelve el otro club a quien lo busca por su slug o su identificador",
    async () => {
      await withMemberOfOwnClub(async (member, clubs) => {
        await assertDenied(member, (client) =>
          client.from("clubs").select("id").eq("slug", clubs.other.slug),
        );
        await assertDenied(member, (client) =>
          client.from("clubs").select("id").eq("id", clubs.other.id),
        );
      });
    },
    RLS_NETWORK_TEST_TIMEOUT_MS,
  );
});
