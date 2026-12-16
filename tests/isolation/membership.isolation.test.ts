// @vitest-environment node
import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { beforeAll, describe, expect, it } from "vitest";
import { createServiceRoleClient } from "@/lib/supabase/service-client";
import {
  ACTIVE_ATTACKERS,
  type ApiRequest,
  ask,
  ATTACKERS,
  clientOf,
  dataOf,
  expectedStatus,
  expectNoTraceOf,
  findSeededId,
} from "../support/cross-club-attack";
import {
  itAnswersAsUnknown,
  itListsNothingForeign,
} from "../support/cross-club-cases";
import { readRowsAsService } from "../support/direct-session";
import {
  expectPaymentsUntouched,
  IS_APP_WITHOUT_STRIPE,
  STRIPE_REFUSAL,
  STRIPE_SKIP_REASON,
  withFakeStripeEnv,
} from "../support/payments-attack";
import type { TestClub } from "../support/two-clubs";
import { describeWithTwoClubs } from "../support/two-clubs-context";
import { CLUB_MEMBERS } from "../support/two-clubs-dataset";

/** La membresía, la tarjeta, el plan y el historial de B, atacados por la
 * API desde cada rol de A (#16). Sin llamar nunca a Stripe. */

const MEMBERSHIP = "/api/v1/membership";
const receiptPathOf = (paymentId: string): string =>
  `${MEMBERSHIP}/payments/${paymentId}/receipt`;
const RECEIPT_NOT_FOUND = {
  status: 404,
  proof: "receipt_not_found",
} as const;
/** El plan que tienen todos los sembrados es Full. */
const OTHER_PLAN = "Student";
/** Un pack que el alta del club siembra en todos los clubes. */
const DEFAULT_PACK_SESSIONS = 5;

/** Los que tienen sesión y pasan de la frontera: el recibo se pide dentro
 * del proceso con su cookie. */
const SIGNED_IN_ACTIVE_MEMBERS = CLUB_MEMBERS.filter(
  ({ isActive }) => isActive,
);

type PaymentListing = {
  readonly payments: readonly { readonly id: string }[];
};

/** Los endpoints que abren una sesión de pago o le piden algo a Stripe. Sin
 * Stripe responden 503 antes de leer nada: lo único que se puede probar es
 * que no leen ni escriben nada de B antes de fallar. */
const STRIPE_ONLY_REQUESTS: readonly ApiRequest[] = [
  { method: "POST", path: `${MEMBERSHIP}/card` },
  { method: "POST", path: `${MEMBERSHIP}/checkout` },
  { method: "POST", path: `${MEMBERSHIP}/retry-payment` },
  {
    method: "POST",
    path: `${MEMBERSHIP}/session-packs/checkout`,
    body: { sessions: DEFAULT_PACK_SESSIONS },
  },
  { method: "POST", path: `${MEMBERSHIP}/plan`, body: { plan: OTHER_PLAN } },
  { method: "DELETE", path: `${MEMBERSHIP}/plan` },
];

function paymentIdsOf(
  service: ReturnType<typeof createServiceRoleClient>,
  club: TestClub,
): Promise<readonly string[]> {
  return readRowsAsService(service, "payments", {
    column: "club_id",
    value: club.id,
  }).then((rows) => rows.map(({ id }) => String(id)));
}

/** El handler del recibo, dentro del proceso del test. Va dentro de
 * `withFakeStripeEnv`, que pone las llaves de Stripe de mentira: así pasa
 * la comprobación de Stripe y busca el pago, que es lo que se ataca. Un pago
 * que no ve se responde sin hablar con Stripe. */
async function askReceiptInProcess(
  appUrl: string,
  cookieHeader: string,
  paymentId: string,
): Promise<{ readonly status: number; readonly body: string }> {
  const { GET } =
    await import("@/app/api/v1/membership/payments/[paymentId]/receipt/route");
  const response = await GET(
    new NextRequest(new URL(receiptPathOf(paymentId), appUrl), {
      headers: { cookie: cookieHeader },
    }),
    { params: Promise.resolve({ paymentId }) },
  );
  return { status: response.status, body: await response.text() };
}

describeWithTwoClubs("membership", ({ clubs, appUrl }) => {
  const service = createServiceRoleClient(process.env);
  const run = { service, clubs, appUrl };
  const { a, b } = clubs;
  let foreignPaymentId: string;

  beforeAll(async () => {
    foreignPaymentId = await findSeededId(service, "payments", b);
  });

  describe("listados", () => {
    itListsNothingForeign(run, [
      { name: "membership", pathOf: () => MEMBERSHIP },
      { name: "membership/prices", pathOf: () => `${MEMBERSHIP}/prices` },
    ]);

    it("GET membership enseña al socio de A sólo sus pagos", async () => {
      const ownPaymentIds = await paymentIdsOf(service, a);

      const { payments } = dataOf<PaymentListing>(
        await ask(clientOf(appUrl, a, "player"), {
          method: "GET",
          path: MEMBERSHIP,
        }),
      );

      expect(payments.map(({ id }) => id)).toEqual(ownPaymentIds);
    });

    it.each(ACTIVE_ATTACKERS.filter(({ key }) => key !== "player"))(
      "GET membership no enseña ningún pago al $attacker de A, que no tiene",
      async ({ key }) => {
        const { payments } = dataOf<PaymentListing>(
          await ask(clientOf(appUrl, a, key), {
            method: "GET",
            path: MEMBERSHIP,
          }),
        );

        expect(payments).toEqual([]);
      },
    );
  });

  describe("identificador de otro club", () => {
    describe.skipIf(!IS_APP_WITHOUT_STRIPE)(
      `por la app, sin Stripe${IS_APP_WITHOUT_STRIPE ? "" : ` (${STRIPE_SKIP_REASON})`}`,
      () => {
        itAnswersAsUnknown(run, [
          {
            name: "GET membership/payments/[paymentId]/receipt",
            foreignId: () => foreignPaymentId,
            requestFor: (id) => ({ method: "GET", path: receiptPathOf(id) }),
            refusal: STRIPE_REFUSAL,
          },
        ]);
      },
    );

    it.each(SIGNED_IN_ACTIVE_MEMBERS)(
      "GET membership/payments/[paymentId]/receipt responde 404 al $role de A con un pago de B, como con uno inventado",
      async ({ key, role: attacker }) => {
        const { cookieHeader } = a.members[key];

        const [foreign, unknown] = await expectPaymentsUntouched(
          service,
          [a, b],
          () =>
            withFakeStripeEnv(() =>
              Promise.all([
                askReceiptInProcess(appUrl, cookieHeader, foreignPaymentId),
                askReceiptInProcess(appUrl, cookieHeader, randomUUID()),
              ]),
            ),
        );

        expect(foreign.status, foreign.body).toBe(RECEIPT_NOT_FOUND.status);
        expect(foreign.body).toContain(RECEIPT_NOT_FOUND.proof);
        expect(foreign, `el recibo de B como ${attacker}`).toEqual(unknown);
        expectNoTraceOf(b, foreign, `recibo de B como ${attacker}`);
      },
    );
  });

  describe("sin identificador: actúan sobre quien llama", () => {
    it.each(ATTACKERS)(
      "PUT membership/plan no toca nada de B ni de A ante el $attacker de A",
      async ({ key, attacker }) => {
        const request: ApiRequest = {
          method: "PUT",
          path: `${MEMBERSHIP}/plan`,
          body: { plan: OTHER_PLAN },
        };

        const answer = await expectPaymentsUntouched(service, [a, b], () =>
          ask(clientOf(appUrl, a, key), request),
        );

        expect(answer.status, answer.body).toBe(expectedStatus(key, 409));
        expectNoTraceOf(b, answer, `PUT membership/plan como ${attacker}`);
      },
    );

    describe.skipIf(!IS_APP_WITHOUT_STRIPE)(
      `sesiones de pago, sin Stripe${IS_APP_WITHOUT_STRIPE ? "" : ` (${STRIPE_SKIP_REASON})`}`,
      () => {
        it.each(
          STRIPE_ONLY_REQUESTS.flatMap((request) =>
            ATTACKERS.map((attacker) => ({
              ...attacker,
              request,
              name: `${request.method} ${request.path}`,
            })),
          ),
        )(
          "$name no lee ni escribe nada de B antes de fallar ante el $attacker de A",
          async ({ key, attacker, request, name }) => {
            const answer = await expectPaymentsUntouched(service, [a, b], () =>
              ask(clientOf(appUrl, a, key), request),
            );

            const expected = expectedStatus(key, STRIPE_REFUSAL.status);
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
});
