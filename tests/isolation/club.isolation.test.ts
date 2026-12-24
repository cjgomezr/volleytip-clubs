// @vitest-environment node
import type { SupabaseClient } from "@supabase/supabase-js";
import sharp from "sharp";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { createServiceRoleClient } from "@/lib/supabase/service-client";
import {
  type ApiAnswer,
  type ApiRequest,
  ask,
  ATTACKERS,
  type AttackerKey,
  clientOf,
  dataOf,
  expectNoTraceOf,
  expectSameAnswerAsUnknown,
  findSeededId,
} from "../support/cross-club-attack";
import {
  createWriteWatcher,
  expectUnmovedByForeignChange,
  itAnswersAsUnknown,
  itListsNothingForeign,
  readClubRows,
  rememberSeededRows,
} from "../support/cross-club-cases";
import { describeSupabaseFailure } from "../support/supabase-retry";
import { listClubFiles, type TestClub } from "../support/two-clubs";
import { describeWithTwoClubs } from "../support/two-clubs-context";

/** La configuración de B, atacada por la API desde cada rol de A (#14). */

const CLUB = "/api/v1/club";
const SETTINGS = `${CLUB}/settings`;
const LOGO = `${SETTINGS}/logo`;
const POSITIONS = `${SETTINGS}/positions`;
const POSITIONS_ORDER = `${POSITIONS}/order`;
const SIGN_IN_TEXTS = `${SETTINGS}/sign-in-texts`;
const SOCIAL_LINKS = `${SETTINGS}/social-links`;
const SESSION_PACKS = `${CLUB}/session-packs`;
const TEAM_LABELS = `${CLUB}/team-labels`;
const LOGOS_BUCKET = "club-logos";

/** Los demás reciben 403 en la frontera. */
const ADMIN_ONLY: readonly AttackerKey[] = ["admin"];
const TEAM_BUILDERS: readonly AttackerKey[] = ["admin", "coach"];

/** La configuración de un club, además de lo que ya vigila cada ataque
 * (posiciones, bitácora y avisos). */
const CONFIGURATION_TABLES = [
  "clubs",
  "club_position_names",
  "club_session_pack_options",
  "club_sign_in_texts",
  "club_social_links",
] as const;
/** Un evento con equipos armados: es lo que cambiaría de nombre si las
 * etiquetas de A llegaran a un evento de B. */
const TEAM_TABLES = ["team_splits", "team_split_members"] as const;
/** Las tablas de configuración que se devuelven borrando y volviendo a
 * poner, con las que apuntan a otras por delante. */
const REPLACED_TABLES = [
  "club_position_names",
  "club_session_pack_options",
  "club_sign_in_texts",
  "club_social_links",
] as const;

const NEW_LABELS = {
  a: { name: "Rojo", color: "#1C6EA4" },
  b: { name: "Verde", color: "#C99A3E" },
};
const NEW_SOCIAL_LINKS = {
  instagram: "https://www.instagram.com/club.nuevo",
  tiktok: null,
  youtube: null,
  facebook: null,
  whatsapp: null,
  website: "https://club-nuevo.example",
};
const NEW_SIGN_IN_TEXTS = {
  en: { tagline: "New tagline", welcome: "New welcome" },
  es: { tagline: "Lema nuevo", welcome: "Bienvenida nueva" },
};
const NEW_POSITION = { names: { en: "Libero", es: "Líbero" } };
const POSITION_NOT_FOUND = {
  status: 404,
  proof: "No existe esa posición en tu club.",
};

type Settings = {
  readonly name: string;
  readonly initials: string | null;
  readonly accentColor: string;
  readonly seasonStartsOn: string | null;
  readonly registrationName: string | null;
};
/** Los campos que se editan, sin lo demás que trae la lectura (el logo). */
function editableFieldsOf(settings: Settings): Settings {
  const { name, initials, accentColor, seasonStartsOn, registrationName } =
    settings;
  return { name, initials, accentColor, seasonStartsOn, registrationName };
}

type Position = { readonly id: string; readonly isArchived?: boolean };

async function createLogo(): Promise<Uint8Array<ArrayBuffer>> {
  const image = sharp({
    create: { width: 8, height: 8, channels: 3, background: "#c99a3e" },
  });
  return new Uint8Array(await image.png().toBuffer());
}

async function expectSupabaseSuccess(
  operation: string,
  call: Parameters<typeof describeSupabaseFailure>[1],
): Promise<void> {
  expect(await describeSupabaseFailure(operation, call)).toBeNull();
}

type ConfigurationRestore = {
  /** Deja la configuración y el logo como se sembraron. */
  readonly restore: () => Promise<void>;
  /** Sólo las filas de las posiciones, con su orden sembrado. */
  readonly restorePositions: () => Promise<void>;
};

/** Apunta la configuración sembrada del club y su logo, y devuelve cómo
 * dejarlos igual después de que un test los cambie. */
async function rememberConfiguration(
  service: SupabaseClient,
  club: TestClub,
): Promise<ConfigurationRestore> {
  const [clubRow] = await readClubRows(service, "clubs", club);
  const logoPath = String(clubRow?.logo_path);
  const logo = await service.storage.from(LOGOS_BUCKET).download(logoPath);
  if (logo.error) {
    throw new Error(`No se pudo leer el logo sembrado: ${logo.error.message}`);
  }
  const positions = await readClubRows(service, "club_positions", club);
  const replaced = await Promise.all(
    REPLACED_TABLES.map(async (table) => ({
      table,
      rows: await readClubRows(service, table, club),
    })),
  );
  const positionIds = positions.map(({ id }) => id).join(",");
  const restorePositions = (): Promise<void> =>
    expectSupabaseSuccess("devolver las posiciones", () =>
      service.from("club_positions").upsert([...positions]),
    );

  const restore = async (): Promise<void> => {
    for (const { table } of replaced) {
      await expectSupabaseSuccess(`vaciar ${table}`, () =>
        service.from(table).delete().eq("club_id", club.id),
      );
    }
    await expectSupabaseSuccess("borrar las posiciones nuevas", () =>
      service
        .from("club_positions")
        .delete()
        .eq("club_id", club.id)
        .not("id", "in", `(${positionIds})`),
    );
    await restorePositions();
    for (const { table, rows } of replaced) {
      await expectSupabaseSuccess(`devolver ${table}`, () =>
        service.from(table).insert([...rows]),
      );
    }
    await expectSupabaseSuccess("devolver la fila del club", () =>
      service
        .from("clubs")
        .update({ ...clubRow })
        .eq("id", club.id),
    );
    await expectSupabaseSuccess("devolver el logo", () =>
      service.storage.from(LOGOS_BUCKET).upload(logoPath, logo.data, {
        contentType: "image/webp",
        upsert: true,
      }),
    );
  };
  return { restore, restorePositions };
}

describeWithTwoClubs("club", ({ clubs, appUrl }) => {
  const service = createServiceRoleClient(process.env);
  const run = { service, clubs, appUrl, tables: CONFIGURATION_TABLES };
  const { a, b } = clubs;
  const expectConfigurationUntouched = createWriteWatcher(CONFIGURATION_TABLES);
  const askAs = (key: AttackerKey, request: ApiRequest): Promise<ApiAnswer> =>
    ask(clientOf(appUrl, a, key), request);
  const readAsAdmin = async <Data>(path: string): Promise<Data> =>
    dataOf<Data>(await askAs("admin", { method: "GET", path }));
  const readActivePositionIds = async (): Promise<readonly string[]> => {
    const { positions } = await readAsAdmin<{
      positions: readonly Position[];
    }>(POSITIONS);
    return positions
      .filter(({ isArchived }) => !isArchived)
      .map(({ id }) => id);
  };
  let ownPositionIds: readonly string[];
  let foreignPositionId: string;

  beforeAll(async () => {
    ownPositionIds = await readActivePositionIds();
    foreignPositionId = await findSeededId(service, "club_positions", b);
  });

  describe("listados", () => {
    itListsNothingForeign(run, [
      {
        name: "club/common-countries",
        pathOf: () => `${CLUB}/common-countries`,
        reachableBy: ADMIN_ONLY,
      },
      { name: "club/positions", pathOf: () => `${CLUB}/positions` },
      { name: "club/session-packs", pathOf: () => SESSION_PACKS },
      {
        name: "club/settings",
        pathOf: () => SETTINGS,
        reachableBy: ADMIN_ONLY,
      },
      {
        name: "club/settings/positions",
        pathOf: () => POSITIONS,
        reachableBy: ADMIN_ONLY,
      },
      {
        name: "club/settings/sign-in-texts",
        pathOf: () => SIGN_IN_TEXTS,
        reachableBy: ADMIN_ONLY,
      },
      {
        name: "club/team-labels",
        pathOf: () => TEAM_LABELS,
        reachableBy: TEAM_BUILDERS,
      },
    ]);

    // Es pública a propósito: las redes se ven antes de entrar. En V1 las
    // resuelve el club por defecto y no la ficha de quien llama (eso es V2,
    // el club en la ruta), así que aquí sólo se afirma que no son las de B.
    it.each(ATTACKERS)(
      "GET club/settings/social-links no enseña nada de B al $attacker de A",
      async ({ key, attacker }) => {
        const answer = await expectConfigurationUntouched(service, [b], () =>
          askAs(key, { method: "GET", path: SOCIAL_LINKS }),
        );

        expect(answer.status, answer.body).toBe(200);
        expectNoTraceOf(b, answer, `GET ${SOCIAL_LINKS} como ${attacker}`);
      },
    );

    it("GET club/settings trae el nombre de A", async () => {
      const settings = await readAsAdmin<Settings>(SETTINGS);

      expect(settings.name).toBe(a.name);
    });

    it("GET club/positions trae sólo posiciones de A", async () => {
      const { positions } = await readAsAdmin<{
        positions: readonly Position[];
      }>(`${CLUB}/positions`);

      const ownIds = (await readClubRows(service, "club_positions", a)).map(
        ({ id }) => id,
      );
      expect(positions.length).toBeGreaterThan(0);
      expect(ownIds).toEqual(
        expect.arrayContaining(positions.map(({ id }) => id)),
      );
    });

    it("GET club/session-packs trae sólo los packs de A", async () => {
      const { packs } = await readAsAdmin<{
        packs: readonly { readonly sessions: number }[];
      }>(SESSION_PACKS);

      const ownPacks = await readClubRows(
        service,
        "club_session_pack_options",
        a,
      );
      expect(packs.map(({ sessions }) => sessions).sort()).toEqual(
        ownPacks.map(({ sessions }) => Number(sessions)).sort(),
      );
    });

    it("GET club/team-labels trae las etiquetas de A", async () => {
      const labels = await readAsAdmin<typeof NEW_LABELS>(TEAM_LABELS);

      expect([labels.a.name, labels.b.name]).toEqual([
        `Azul ${a.marker}`,
        `Oro ${a.marker}`,
      ]);
    });

    it("GET club/common-countries no se mueve cuando cambian los países de B", async () => {
      const path = `${CLUB}/common-countries`;

      await expectUnmovedByForeignChange(service, b, {
        table: "members",
        change: { country: "NZ" },
        own: {
          client: clientOf(appUrl, a, "admin"),
          request: { method: "GET", path },
        },
        foreign: {
          client: clientOf(appUrl, b, "admin"),
          request: { method: "GET", path },
        },
      });
    });
  });

  describe("identificador de otro club", () => {
    const changes: readonly {
      readonly what: string;
      readonly body: Readonly<Record<string, unknown>>;
    }[] = [
      { what: "renombrarla", body: NEW_POSITION },
      { what: "archivarla", body: { isArchived: true } },
      { what: "cambiar su mínimo", body: { minPerTeam: 2 } },
      { what: "abreviarla", body: { shortNames: { en: "LIB", es: "LIB" } } },
    ];

    itAnswersAsUnknown(
      run,
      changes.map(({ what, body }) => ({
        name: `PATCH club/settings/positions/[id] para ${what}`,
        foreignId: () => foreignPositionId,
        requestFor: (id) => ({
          method: "PATCH",
          path: `${POSITIONS}/${id}`,
          body,
        }),
        reachableBy: ADMIN_ONLY,
        refusal: POSITION_NOT_FOUND,
      })),
    );
  });

  describe("identificador de otro club en el cuerpo", () => {
    const orderRefusal = { status: 409, proof: "club_positions_changed" };

    itAnswersAsUnknown(run, [
      {
        name: "PUT club/settings/positions/order con una posición de más",
        foreignId: () => foreignPositionId,
        requestFor: (id) => ({
          method: "PUT",
          path: POSITIONS_ORDER,
          body: { positionIds: [...ownPositionIds, id] },
        }),
        reachableBy: ADMIN_ONLY,
        refusal: orderRefusal,
      },
      {
        name: "PUT club/settings/positions/order con una posición cambiada",
        foreignId: () => foreignPositionId,
        requestFor: (id) => ({
          method: "PUT",
          path: POSITIONS_ORDER,
          body: { positionIds: [...ownPositionIds.slice(1), id] },
        }),
        reachableBy: ADMIN_ONLY,
        refusal: orderRefusal,
      },
    ]);

    it.each(["clubId", "club_id", "id", "slug"])(
      "PATCH club/settings no acepta un %s que apunte a B",
      async (field) => {
        const fields = editableFieldsOf(await readAsAdmin<Settings>(SETTINGS));
        const target = field === "slug" ? b.slug : b.id;

        const answer = await expectConfigurationUntouched(service, [a, b], () =>
          askAs("admin", {
            method: "PATCH",
            path: SETTINGS,
            body: {
              ...fields,
              name: "Club tomado",
              expected: fields,
              [field]: target,
            },
          }),
        );

        expect(answer.status, answer.body).toBe(400);
        expect(answer.body).toContain("(cuerpo)");
      },
    );
  });

  describe("lo que A cambia en lo suyo", () => {
    let configuration: ConfigurationRestore;
    let sweepOwnRows: () => Promise<void>;
    let foreignEventWithTeams: string;

    beforeAll(async () => {
      configuration = await rememberConfiguration(service, a);
      sweepOwnRows = await rememberSeededRows(service, a);
      const [split] = await readClubRows(service, "team_splits", b);
      if (split === undefined) {
        throw new Error(
          `${b.name} no tiene equipos armados: no hay qué atacar`,
        );
      }
      foreignEventWithTeams = String(split.event_id);
    });

    afterEach(async () => {
      await configuration.restore();
      // Las posiciones se leen de una memoria de la app, que sólo se vacía
      // al escribirlas por la API: sin esto, los archivos que corren después
      // verían durante minutos las que este acaba de borrar.
      const reordered = await askAs("admin", {
        method: "PUT",
        path: POSITIONS_ORDER,
        body: { positionIds: ownPositionIds },
      });
      expect(reordered.status, reordered.body).toBe(200);
      // Reordenar por la API numera las posiciones desde 1, y la siembra no
      // las deja así: se devuelven otra vez, ya con la memoria vacía.
      await configuration.restorePositions();
      await sweepOwnRows();
    });

    /** Corre un cambio del Admin de A, afirma que salió bien y que ni las
     * filas ni los archivos de B se movieron. */
    async function expectOnlyOwnClubChanged(
      request: ApiRequest,
    ): Promise<ApiAnswer> {
      const foreignFiles = await listClubFiles(service, b.id);

      const answer = await expectConfigurationUntouched(service, [b], () =>
        askAs("admin", request),
      );

      expect(answer.status, answer.body).toBeLessThan(300);
      expectNoTraceOf(
        b,
        answer,
        `${request.method} ${request.path} como Admin`,
      );
      expect(await listClubFiles(service, b.id)).toEqual(foreignFiles);
      return answer;
    }

    const plainChanges: readonly {
      readonly name: string;
      readonly request: () => ApiRequest;
    }[] = [
      {
        name: "PUT club/settings/sign-in-texts",
        request: () => ({
          method: "PUT",
          path: SIGN_IN_TEXTS,
          body: NEW_SIGN_IN_TEXTS,
        }),
      },
      {
        name: "PUT club/settings/social-links",
        request: () => ({
          method: "PUT",
          path: SOCIAL_LINKS,
          body: NEW_SOCIAL_LINKS,
        }),
      },
      {
        name: "PUT club/session-packs",
        request: () => ({
          method: "PUT",
          path: SESSION_PACKS,
          body: { sessions: [3, 7] },
        }),
      },
      {
        name: "PATCH club/team-labels",
        request: () => ({
          method: "PATCH",
          path: TEAM_LABELS,
          body: NEW_LABELS,
        }),
      },
      {
        name: "POST club/settings/positions",
        request: () => ({
          method: "POST",
          path: POSITIONS,
          body: NEW_POSITION,
        }),
      },
      {
        name: "PATCH club/settings/positions/[id]",
        request: () => ({
          method: "PATCH",
          path: `${POSITIONS}/${ownPositionIds[0]}`,
          body: { minPerTeam: 2 },
        }),
      },
      {
        name: "PUT club/settings/positions/order",
        request: () => ({
          method: "PUT",
          path: POSITIONS_ORDER,
          body: { positionIds: [...ownPositionIds].reverse() },
        }),
      },
      {
        name: "DELETE club/settings/logo",
        request: () => ({ method: "DELETE", path: LOGO }),
      },
    ];

    it.each(plainChanges)("$name no toca nada de B", async ({ request }) => {
      await expectOnlyOwnClubChanged(request());
    });

    it("PUT club/settings/logo no toca nada de B", async () => {
      const answer = await expectOnlyOwnClubChanged({
        method: "PUT",
        path: LOGO,
        body: await createLogo(),
      });

      const { logoUrl } = dataOf<{ logoUrl: string }>(answer);
      expect(logoUrl).toContain(`/${LOGOS_BUCKET}/${a.id}/`);
    });

    it("PATCH club/settings cambia el nombre de A y no el de B", async () => {
      const fields = editableFieldsOf(await readAsAdmin<Settings>(SETTINGS));

      await expectOnlyOwnClubChanged({
        method: "PATCH",
        path: SETTINGS,
        body: { ...fields, name: "Club renombrado", expected: fields },
      });

      const [ownClub] = await readClubRows(service, "clubs", a);
      expect(ownClub?.name).toBe("Club renombrado");
    });

    it("PATCH club/team-labels con un clubId de B en el cuerpo cambia las de A", async () => {
      await expectOnlyOwnClubChanged({
        method: "PATCH",
        path: TEAM_LABELS,
        body: { ...NEW_LABELS, clubId: b.id, club_id: b.id },
      });

      const [ownClub] = await readClubRows(service, "clubs", a);
      expect(ownClub?.team_a_name).toBe(NEW_LABELS.a.name);
    });

    it.each(ATTACKERS.filter(({ key }) => TEAM_BUILDERS.includes(key)))(
      "PATCH club/team-labels con un evento de B no cambia sus equipos ante el $attacker de A",
      async ({ key, attacker }) => {
        const expectForeignTeamsUntouched = createWriteWatcher([
          ...CONFIGURATION_TABLES,
          ...TEAM_TABLES,
        ]);

        const answer = await expectForeignTeamsUntouched(service, [b], () =>
          expectSameAnswerAsUnknown(clientOf(appUrl, a, key), {
            attacker,
            foreign: foreignEventWithTeams,
            requestFor: (eventId) => ({
              method: "PATCH",
              path: TEAM_LABELS,
              body: { ...NEW_LABELS, eventId, applyToPublished: true },
            }),
          }),
        );

        expect(dataOf(answer)).toMatchObject({ eventSplit: "none" });
      },
    );
  });
});
