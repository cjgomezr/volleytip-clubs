import { describe, expect, it } from "vitest";
import { NO_SIGN_IN_TEXTS } from "@/lib/club/sign-in-texts";
import { NO_SOCIAL_LINKS } from "@/lib/club/social-links";
import {
  fetchClubBrandRow,
  fetchClubSocialLinks,
} from "@/lib/club/supabase-club-brand";
import { readSupabaseServiceRoleConfig } from "@/lib/supabase/config";
import { NETWORK_TEST_TIMEOUT_MS } from "../../support/network-test-timeout";

/**
 * La lectura de la marca contra `volleytip-clubs-dev` (#292). La base de desarrollo
 * tiene más clubes que el sembrado (los crean otros tests), así que esto prueba
 * también que se lee el de la instalación y no otro.
 */

const hasCredentials =
  readSupabaseServiceRoleConfig(process.env).kind === "configured";
if (!hasCredentials) {
  console.warn("⚠ marca del club: test saltado, falta la config de Supabase");
}

describe.skipIf(!hasCredentials)("lectura de la marca en Supabase", () => {
  it(
    "lee el nombre y las iniciales sembrados del club de la instalación",
    async () => {
      const row = await fetchClubBrandRow(process.env);

      expect(row).toEqual({
        name: "Victoria Seadragons",
        initials: "VS",
        accentColor: "#1c6ea4",
        logoUrl: null,
        // El club sembrado ya existía cuando nació la columna: 0094 le deja
        // el "AUF" de siempre (#967).
        registrationName: "AUF",
        signInTexts: NO_SIGN_IN_TEXTS,
      });
    },
    NETWORK_TEST_TIMEOUT_MS,
  );
});

describe.skipIf(!hasCredentials)("lectura de las redes en Supabase", () => {
  // #964: las capturas de la entrada dan por hecho un club sin redes.
  it(
    "lee las redes del club de la instalación, que no tiene ninguna",
    async () => {
      expect(await fetchClubSocialLinks(process.env)).toEqual(NO_SOCIAL_LINKS);
    },
    NETWORK_TEST_TIMEOUT_MS,
  );
});

describe("lectura de la marca sin Supabase configurado", () => {
  it("falla nombrando las variables que faltan", async () => {
    await expect(fetchClubBrandRow({})).rejects.toThrow(
      /NEXT_PUBLIC_SUPABASE_URL/,
    );
  });
});
