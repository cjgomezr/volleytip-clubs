// @vitest-environment node
import { expect, it } from "vitest";
import { createServiceRoleClient } from "@/lib/supabase/service-client";
import {
  ask,
  ATTACKERS,
  type AttackerKey,
  clientOf,
  dataOf,
  expectClubsIntact,
  expectedStatus,
  expectNoTraceOf,
  expectUnchangedByNewClub,
} from "../support/cross-club-attack";
import { withoutSignatures } from "../support/signed-urls";
import { describeWithTwoClubs } from "../support/two-clubs-context";

/** Los datos de B, buscados por la API desde cada rol de A (#12). */

const SEARCH = "/api/v1/search";
const EMPTY_GROUP = { total: 0, items: [] };
const NOTHING_FOUND = {
  members: EMPTY_GROUP,
  events: EMPTY_GROUP,
  news: EMPTY_GROUP,
};

type Totals = Readonly<
  Record<"members" | "events" | "news", { readonly total: number }>
>;

function searchFor(text: string): string {
  return `${SEARCH}?q=${encodeURIComponent(text)}`;
}

describeWithTwoClubs("search · listados", ({ clubs, appUrl, rowCounts }) => {
  const service = createServiceRoleClient(process.env);
  const { a, b } = clubs;
  const asMemberOfA = (key: AttackerKey) => clientOf(appUrl, a, key);

  // El segundo de cada cosa sólo existe en B, que tiene el doble que A.
  it.each(
    [b.marker, "Entrenamiento que viene 2", "Noticia 2"].flatMap((text) =>
      ATTACKERS.map((attacker) => ({ ...attacker, text })),
    ),
  )(
    'GET "$text" no encuentra nada para el $attacker de A',
    async ({ key, attacker, text }) => {
      const path = searchFor(text);

      const answer = await expectClubsIntact(service, [b], () =>
        ask(asMemberOfA(key), { method: "GET", path }),
      );

      const attack = `GET ${path} como ${attacker}`;
      expect(answer.status, `${attack}: ${answer.body}`).toBe(
        expectedStatus(key, 200),
      );
      expectNoTraceOf(b, answer, attack);
      if (answer.status === 200) {
        expect(dataOf(answer), attack).toEqual(NOTHING_FOUND);
      }
    },
  );

  it.each(
    ["Socio", "Entrenamiento", "Noticia"].flatMap((text) =>
      ATTACKERS.map((attacker) => ({ ...attacker, text })),
    ),
  )(
    'GET "$text", que está en los dos clubes, no enseña nada de B al $attacker de A',
    async ({ key, attacker, text }) => {
      const path = searchFor(text);

      const answer = await expectClubsIntact(service, [b], () =>
        ask(asMemberOfA(key), { method: "GET", path }),
      );

      expect(answer.status, answer.body).toBe(expectedStatus(key, 200));
      expectNoTraceOf(b, answer, `GET ${path} como ${attacker}`);
    },
  );

  // Es además la prueba de que la búsqueda encuentra: sin esto, una que nunca
  // devolviera nada pasaría todos los casos de arriba.
  it("GET con el marcador de A cuenta sólo lo de A", async () => {
    const path = searchFor(a.marker);
    const askAs = async (key: AttackerKey) =>
      dataOf<Totals>(await ask(asMemberOfA(key), { method: "GET", path }));

    const asAdmin = await askAs("admin");
    const asPlayer = await askAs("player");

    expect(asAdmin.members.total).toBe(rowCounts.a.members);
    expect(asAdmin.events.total).toBe(rowCounts.a.events);
    expect(asPlayer.news.total).toBe(rowCounts.a.news_posts);
  });

  it("un club recién creado no cambia los resultados de A", async () => {
    await expectUnchangedByNewClub(
      [a.marker, b.marker].map((text) => ({
        client: withoutSignatures(asMemberOfA("player")),
        request: { method: "GET", path: searchFor(text) },
      })),
    );
  });
});
