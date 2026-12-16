// @vitest-environment node
import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { afterAll, describe, expect, it } from "vitest";
import { STRIPE_WEBHOOK_API_PATH } from "@/lib/auth/routes";
import { createStripeWebhookGateway } from "@/lib/membership/supabase-membership-gateways";
import { createServiceRoleClient } from "@/lib/supabase/service-client";
import {
  ask,
  ATTACKERS,
  clientOf,
  expectNoTraceOf,
} from "../support/cross-club-attack";
import {
  expectNoPaymentChanges,
  expectPaymentsUntouched,
  IS_APP_WITHOUT_STRIPE,
  STRIPE_REFUSAL,
  STRIPE_SKIP_REASON,
  withFakeStripeEnv,
} from "../support/payments-attack";
import { describeSupabaseFailure } from "../support/supabase-retry";
import { describeWithTwoClubs } from "../support/two-clubs-context";

/** El webhook de Stripe, atacado con eventos construidos en el test (#16).
 * No lleva sesión: lo llama Stripe. La ruta saca el club del socio de la
 * base, nunca del evento, así que un evento que dice "club A" con un socio
 * de B sólo se puede armar contra el adaptador que usa la ruta, que es por
 * donde se ataca aquí. */

const STRIPE_EVENTS_TABLE = "stripe_events";
/** Lo que responde Postgres cuando el pago no es de un socio de ese club. */
const SAME_CLUB_PAYMENT_GUARD = "payments_member_same_club_fkey";
const AMOUNT_CENTS = 4_500;
const PACK_SESSIONS = 5;
const INVALID_SIGNATURE = { status: 400, proof: "invalid_signature" } as const;

describeWithTwoClubs("stripe", ({ clubs, appUrl }) => {
  const service = createServiceRoleClient(process.env);
  const gateway = createStripeWebhookGateway(service);
  const { a, b } = clubs;
  const eventIds: string[] = [];

  /** Un evento nuevo, apuntado para borrarlo al final si llegó a entrar. */
  function newEvent(type: string): {
    readonly id: string;
    readonly type: string;
    readonly created: Date;
  } {
    const id = `evt_isolation_${randomUUID()}`;
    eventIds.push(id);
    return { id, type, created: new Date() };
  }

  /** El socio de B, con el club de A. */
  const mismatchedOwner = () => ({
    userId: b.members.player.userId,
    clubId: a.id,
  });

  afterAll(async () => {
    const failure = await describeSupabaseFailure("borrar los eventos", () =>
      service.from(STRIPE_EVENTS_TABLE).delete().in("id", eventIds),
    );
    expect(failure).toBeNull();
  });

  describe("evento con el club de A y un socio de B", () => {
    it("una membresía que cambia no toca la de nadie", async () => {
      const outcome = await expectNoPaymentChanges(service, [a, b], () =>
        gateway.applyEvent({
          event: newEvent("customer.subscription.updated"),
          owner: mismatchedOwner(),
          writes: {
            membership: {
              status: "past_due",
              stripeCustomerId: `cus_isolation_${randomUUID()}`,
            },
            payment: null,
            warnings: [],
          },
        }),
      );

      // Se apunta el evento, pero la membresía va por socio y club a la vez y
      // ninguna fila cumple las dos cosas.
      expect(outcome).toBe("applied");
    });

    it("un pago de una cuota se rechaza sin escribir nada", async () => {
      await expectPaymentsUntouched(service, [a, b], async () => {
        await expect(
          gateway.applyEvent({
            event: newEvent("invoice.paid"),
            owner: mismatchedOwner(),
            writes: {
              membership: { status: "active" },
              payment: {
                invoiceId: `in_isolation_${randomUUID()}`,
                amountCents: AMOUNT_CENTS,
                currency: "aud",
                description: "Cuota",
                status: "paid",
                paidAt: new Date(),
                card: null,
                failureReason: null,
              },
              warnings: [],
            },
          }),
        ).rejects.toThrow(SAME_CLUB_PAYMENT_GUARD);
      });
    });

    it("un pack de sesiones se rechaza sin escribir nada", async () => {
      await expectPaymentsUntouched(service, [a, b], async () => {
        await expect(
          gateway.applySessionPackPayment({
            event: newEvent("checkout.session.completed"),
            owner: mismatchedOwner(),
            sessions: PACK_SESSIONS,
            payment: {
              paymentIntentId: `pi_isolation_${randomUUID()}`,
              amountCents: AMOUNT_CENTS,
              currency: "aud",
              description: "Pack",
              paidAt: new Date(),
            },
            card: null,
          }),
        ).rejects.toThrow(SAME_CLUB_PAYMENT_GUARD);
      });
    });

    it("un levy se rechaza sin escribir nada", async () => {
      await expectPaymentsUntouched(service, [a, b], async () => {
        await expect(
          gateway.applyLevyPayment({
            event: newEvent("checkout.session.completed"),
            owner: mismatchedOwner(),
            payment: {
              paymentIntentId: `pi_isolation_${randomUUID()}`,
              amountCents: AMOUNT_CENTS,
              currency: "aud",
              description: "Levy",
              paidAt: new Date(),
              productId: `prod_isolation_${randomUUID()}`,
              option: null,
            },
            quantity: 1,
            card: null,
          }),
        ).rejects.toThrow(SAME_CLUB_PAYMENT_GUARD);
      });
    });
  });

  describe("la ruta", () => {
    it("un evento sin firmar no llega a la base", async () => {
      const { POST } = await import("@/app/api/v1/stripe/webhook/route");
      const event = newEvent("invoice.paid");

      const response = await expectPaymentsUntouched(service, [a, b], () =>
        withFakeStripeEnv(() =>
          POST(
            new NextRequest(new URL(STRIPE_WEBHOOK_API_PATH, appUrl), {
              method: "POST",
              body: JSON.stringify({ ...event, data: { object: {} } }),
              headers: { "stripe-signature": "t=1,v1=firma-inventada" },
            }),
          ),
        ),
      );

      expect(response.status).toBe(INVALID_SIGNATURE.status);
      await expect(response.text()).resolves.toContain(INVALID_SIGNATURE.proof);
    });

    describe.skipIf(!IS_APP_WITHOUT_STRIPE)(
      `por la app, sin Stripe${IS_APP_WITHOUT_STRIPE ? "" : ` (${STRIPE_SKIP_REASON})`}`,
      () => {
        it.each(ATTACKERS)(
          "POST stripe/webhook no lee ni escribe nada de B antes de fallar ante el $attacker de A",
          async ({ key, attacker }) => {
            const answer = await expectPaymentsUntouched(service, [a, b], () =>
              ask(clientOf(appUrl, a, key), {
                method: "POST",
                path: STRIPE_WEBHOOK_API_PATH,
                body: { id: `evt_isolation_${randomUUID()}` },
                headers: { "stripe-signature": "t=1,v1=firma-inventada" },
              }),
            );

            // Lo llama Stripe, no un socio: no pasa por la sesión, así que
            // responde lo mismo a todos.
            expect(answer.status, answer.body).toBe(STRIPE_REFUSAL.status);
            expect(answer.body).toContain(STRIPE_REFUSAL.proof);
            expectNoTraceOf(b, answer, `POST stripe/webhook como ${attacker}`);
          },
        );
      },
    );
  });
});
