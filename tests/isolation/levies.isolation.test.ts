// @vitest-environment node
import type Stripe from "stripe";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readLevyPayers } from "@/lib/membership/levy-payers";
import { readLevyBuyers, readLevySales } from "@/lib/membership/levy-sales";
import {
  createClubMembersGateway,
  createLevyPaymentsGateway,
} from "@/lib/membership/supabase-levy-payers-gateways";
import { createLevySalesPaymentsGateway } from "@/lib/membership/supabase-levy-sales-gateways";
import { createServiceRoleClient } from "@/lib/supabase/service-client";
import {
  type ApiAnswer,
  type ApiRequest,
  ask,
  ATTACKERS,
  type AttackerKey,
  clientOf,
  dataOf,
  expectedStatus,
  expectNoTraceOf,
} from "../support/cross-club-attack";
import {
  itAnswersAsUnknown,
  itListsNothingForeign,
} from "../support/cross-club-cases";
import {
  expectPaymentsUntouched,
  IS_APP_WITHOUT_STRIPE,
  removePayments,
  seedLevyPurchases,
  STRIPE_REFUSAL,
  STRIPE_SKIP_REASON,
} from "../support/payments-attack";
import { describeWithTwoClubs } from "../support/two-clubs-context";

/** Los levies y extras de B, atacados por la API desde cada rol de A (#16).
 * Sin llamar nunca a Stripe: lo que sólo se puede leer con su catálogo se
 * prueba con los adaptadores de la base de verdad y el catálogo doblado como
 * en `tests/unit/membership/levy-sales.integration.test.ts`. */

const LEVIES = "/api/v1/levies";
/** Coach y Player reciben 403 en la frontera. */
const TREASURERS: readonly AttackerKey[] = ["admin", "committee"];
const TREASURER_KEYS = ["admin", "committee"] as const;
const LEVY_CENTS = 3_000;

type BuyersListing = {
  readonly buyers: readonly { readonly userId: string }[];
};

/** Lo que el comité vende en Stripe es de la cuenta, no de un club: el
 * mismo producto lo pueden comprar socios de los dos. */
function levyProduct(productId: string, priceId: string): Stripe.Product {
  return {
    id: productId,
    object: "product",
    name: "Nationals",
    description: null,
    active: true,
    metadata: { seadragons_kind: "levy" },
    default_price: {
      id: priceId,
      object: "price",
      active: true,
      type: "one_time",
      currency: "aud",
      unit_amount: LEVY_CENTS,
    },
  } as unknown as Stripe.Product;
}

/** Un informe leído sin la app, con la forma de una respuesta para poder
 * buscar en él lo de B. */
function asAnswer(report: unknown): ApiAnswer {
  return { status: 200, body: JSON.stringify(report) };
}

describeWithTwoClubs("levies", ({ clubs, appUrl }) => {
  const service = createServiceRoleClient(process.env);
  const run = { service, clubs, appUrl };
  const { a, b } = clubs;
  const sharedProductId = `prod_isolation_${clubs.runId}`;
  const sharedPriceId = `price_isolation_${clubs.runId}`;
  const foreignProductId = `prod_isolation_${clubs.runId}_b`;
  let seededIds: readonly string[] = [];

  beforeAll(async () => {
    seededIds = await seedLevyPurchases(service, [
      {
        club: a,
        userId: a.members.player.userId,
        productId: sharedProductId,
        quantity: 1,
      },
      {
        club: b,
        userId: b.members.player.userId,
        productId: sharedProductId,
        quantity: 2,
      },
      {
        club: b,
        userId: b.members.committee.userId,
        productId: foreignProductId,
        quantity: 1,
      },
    ]);
  });

  afterAll(async () => {
    await removePayments(service, seededIds);
  });

  const buyersPath = (productId: string): string =>
    `${LEVIES}/products/${productId}/buyers`;

  describe("listados", () => {
    itListsNothingForeign(run, [
      {
        name: "levies/products/[productId]/buyers",
        pathOf: () => buyersPath(sharedProductId),
        reachableBy: TREASURERS,
      },
    ]);

    it.each(TREASURER_KEYS)(
      "GET levies/products/[productId]/buyers da al %s de A sólo la compra de A",
      async (key) => {
        const { buyers } = dataOf<BuyersListing>(
          await ask(clientOf(appUrl, a, key), {
            method: "GET",
            path: buyersPath(sharedProductId),
          }),
        );

        expect(buyers.map(({ userId }) => userId)).toEqual([
          a.members.player.userId,
        ]);
      },
    );

    describe.skipIf(!IS_APP_WITHOUT_STRIPE)(
      `por la app, sin Stripe${IS_APP_WITHOUT_STRIPE ? "" : ` (${STRIPE_SKIP_REASON})`}`,
      () => {
        const stripeListings: readonly {
          readonly request: () => ApiRequest;
          readonly reachableBy?: readonly AttackerKey[];
        }[] = [
          { request: () => ({ method: "GET", path: LEVIES }) },
          {
            request: () => ({ method: "GET", path: `${LEVIES}/sales` }),
            reachableBy: TREASURERS,
          },
          {
            request: () => ({
              method: "GET",
              path: `${LEVIES}/${sharedPriceId}/payers`,
            }),
            reachableBy: TREASURERS,
          },
          {
            request: () => ({
              method: "POST",
              path: `${LEVIES}/${sharedPriceId}/checkout`,
            }),
          },
        ];

        it.each(
          stripeListings.flatMap((listing) =>
            ATTACKERS.map((attacker) => ({
              ...attacker,
              ...listing,
              name: `${listing.request().method} ${listing.request().path.replace(sharedPriceId, "[priceId]")}`,
            })),
          ),
        )(
          "$name no lee ni escribe nada de B antes de fallar ante el $attacker de A",
          async ({ key, attacker, request, reachableBy, name }) => {
            const answer = await expectPaymentsUntouched(service, [a, b], () =>
              ask(clientOf(appUrl, a, key), request()),
            );

            const expected = expectedStatus(
              key,
              STRIPE_REFUSAL.status,
              reachableBy,
            );
            expect(answer.status, answer.body).toBe(expected);
            if (expected === STRIPE_REFUSAL.status) {
              expect(answer.body).toContain(STRIPE_REFUSAL.proof);
            }
            expectNoTraceOf(b, answer, `${name} como ${attacker}`);
          },
        );
      },
    );
  });

  describe("identificador de otro club", () => {
    itAnswersAsUnknown(run, [
      {
        name: "GET levies/products/[productId]/buyers",
        foreignId: () => foreignProductId,
        requestFor: (id) => ({ method: "GET", path: buyersPath(id) }),
        reachableBy: TREASURERS,
        refusal: { status: 200, proof: '"buyers":[]' },
      },
    ]);
  });

  describe("con el catálogo de Stripe doblado", () => {
    const clubMembers = createClubMembersGateway(service);

    it.each(TREASURER_KEYS)(
      "las ventas que lee el %s de A no traen nada de B",
      async (key) => {
        const reading = await expectPaymentsUntouched(service, [a, b], () =>
          readLevySales(
            {
              clubMembers,
              levyPayments: createLevySalesPaymentsGateway(service),
              stripe: {
                kind: "configured",
                products: { listProducts: async () => [] },
              },
            },
            { callerId: a.members[key].userId },
          ),
        );

        if (reading.kind !== "read") {
          throw new Error(`se esperaban las ventas y llegó ${reading.reason}`);
        }
        expect(
          reading.sales.map(({ productId, soldQuantity, buyerCount }) => ({
            productId,
            soldQuantity,
            buyerCount,
          })),
        ).toEqual([
          { productId: sharedProductId, soldQuantity: 1, buyerCount: 1 },
        ]);
        expectNoTraceOf(b, asAnswer(reading), `ventas como ${key}`);
      },
    );

    it.each(TREASURER_KEYS)(
      "los pagadores que lee el %s de A son sólo de A",
      async (key) => {
        const reading = await expectPaymentsUntouched(service, [a, b], () =>
          readLevyPayers(
            {
              clubMembers,
              levyPayments: createLevyPaymentsGateway(service),
              stripe: {
                kind: "configured",
                catalog: {
                  listActiveProducts: async () => [
                    levyProduct(sharedProductId, sharedPriceId),
                  ],
                },
              },
            },
            { callerId: a.members[key].userId, priceId: sharedPriceId },
          ),
        );

        if (reading.kind !== "read") {
          throw new Error(
            `se esperaban los pagadores y llegó ${reading.reason}`,
          );
        }
        expect(reading.report.payers.map(({ userId }) => userId)).toEqual([
          a.members.player.userId,
        ]);
        expectNoTraceOf(b, asAnswer(reading), `pagadores como ${key}`);
      },
    );

    it("los compradores de un extra que sólo compró B no existen para A", async () => {
      const buyers = await readLevyBuyers(
        {
          clubMembers,
          levyPayments: createLevySalesPaymentsGateway(service),
        },
        { callerId: a.members.admin.userId, productId: foreignProductId },
      );

      expect(buyers).toEqual([]);
    });
  });
});
