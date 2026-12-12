import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_CLUB_SLUG } from "@/lib/auth/supabase-auth-gateways";
import { DEFAULT_CLUB_BRAND } from "@/lib/club/club-brand";
import { NO_SIGN_IN_TEXTS } from "@/lib/club/sign-in-texts";
import { NO_SOCIAL_LINKS } from "@/lib/club/social-links";

/**
 * Las pantallas sin sesión leen la marca con la base cerrada a `anon` (#19,
 * RF-7 del PRD de V1). Aquí la base es un `fetch` de mentira que contesta como
 * PostgREST: rechaza cualquier llave que no sea la de servicio.
 */

const SUPABASE_URL = "https://base.example.test";
const ANON_KEY = "llave-anonima";
const SERVICE_ROLE_KEY = "llave-de-servicio";
const CLUB_ID = "club-propio";

const INSTALLED_CLUB = {
  name: "Hobart Orcas",
  initials: "HO",
  accentColor: "#0b5d3b",
  logoPath: "club-propio/logo.png",
  registrationName: null,
  signInTextRows: [
    { locale: "es", tagline: "Al agua.", welcome: "Entrena con nosotros." },
  ],
};

type StoredClub = {
  readonly signInTextRows: readonly unknown[];
  readonly socialLinks: readonly unknown[];
};

const CLUB_WITH_EVERYTHING: StoredClub = {
  signInTextRows: INSTALLED_CLUB.signInTextRows,
  socialLinks: [{ network: "website", url: "https://orcas.example" }],
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

/** La base con un solo club bajo el slug de la instalación. Preguntar por
 * otro slug u otro club es un error, para que no pase por bueno. */
function answerLikePrivateDatabase(stored: StoredClub): typeof fetch {
  return async (input, init) => {
    const request = new Request(input, init);
    const { pathname, searchParams } = new URL(request.url);
    if (request.headers.get("apikey") !== SERVICE_ROLE_KEY) {
      return jsonResponse(
        { code: "42501", message: "permission denied for table clubs" },
        401,
      );
    }
    if (
      pathname === "/rest/v1/clubs" &&
      searchParams.get("slug") === `eq.${DEFAULT_CLUB_SLUG}`
    ) {
      return searchParams.get("select") === "id"
        ? jsonResponse({ id: CLUB_ID })
        : jsonResponse({
            ...INSTALLED_CLUB,
            signInTextRows: stored.signInTextRows,
          });
    }
    if (
      pathname === "/rest/v1/club_social_links" &&
      searchParams.get("club_id") === `eq.${CLUB_ID}`
    ) {
      return jsonResponse(stored.socialLinks);
    }
    throw new Error(`petición inesperada: ${request.url}`);
  };
}

/** Con el módulo recién cargado: la caché de la marca vive en él, y un test no
 * debe leer la del anterior. */
async function readFreshClubBrand(): Promise<unknown> {
  vi.resetModules();
  const { readClubBrand } = await import("@/lib/club/supabase-club-brand");
  return readClubBrand();
}

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", SUPABASE_URL);
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", ANON_KEY);
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", SERVICE_ROLE_KEY);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("la marca con la lectura pública cerrada", () => {
  it("trae el nombre, el logo, el color, los textos y las redes del club", async () => {
    vi.stubGlobal("fetch", answerLikePrivateDatabase(CLUB_WITH_EVERYTHING));

    const brand = await readFreshClubBrand();

    expect(brand).toEqual({
      name: "Hobart Orcas",
      initials: "HO",
      accentColor: "#0b5d3b",
      logoUrl: `${SUPABASE_URL}/storage/v1/object/public/club-logos/club-propio/logo.png`,
      registrationName: null,
      signInTexts: {
        ...NO_SIGN_IN_TEXTS,
        es: { tagline: "Al agua.", welcome: "Entrena con nosotros." },
      },
      socialLinks: { ...NO_SOCIAL_LINKS, website: "https://orcas.example" },
    });
  });

  it("deja sin textos ni redes a un club que no los escribió, sin error", async () => {
    const reportedErrors = vi.spyOn(console, "error");
    vi.stubGlobal(
      "fetch",
      answerLikePrivateDatabase({ signInTextRows: [], socialLinks: [] }),
    );

    const brand = await readFreshClubBrand();

    expect(brand).toMatchObject({
      name: "Hobart Orcas",
      signInTexts: NO_SIGN_IN_TEXTS,
      socialLinks: NO_SOCIAL_LINKS,
    });
    expect(reportedErrors).not.toHaveBeenCalled();
  });

  it("con la base inalcanzable devuelve el respaldo y registra el fallo", async () => {
    const reportedErrors = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    vi.stubGlobal("fetch", async () => {
      throw new TypeError("fetch failed");
    });

    const brand = await readFreshClubBrand();

    expect(brand).toEqual(DEFAULT_CLUB_BRAND);
    expect(reportedErrors).toHaveBeenCalled();
  });
});
