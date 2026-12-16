import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { expect } from "vitest";
import { isStripeConfigured } from "@/lib/stripe/stripe-client";
import { expectNothingWritten } from "./cross-club-cases";
import { readRowsAsService, type Row } from "./direct-session";
import { describeSupabaseFailure, withSupabaseRetry } from "./supabase-retry";
import type { TestClub } from "./two-clubs";

/** Lo que repiten los ataques a membresías, cobros y ventas (#16). */

const PAYMENTS_TABLE = "payments";
/** Sin `club_id`: el id de cada evento que el webhook ya aplicó. */
const STRIPE_EVENTS_TABLE = "stripe_events";

/** Las mismas llaves de mentira que usan los tests de integración del
 * webhook: bastan para que la app se crea configurada, y nunca llegan a la
 * red porque los casos que las usan se paran antes de hablar con Stripe. */
const FAKE_STRIPE_ENV = {
  STRIPE_SECRET_KEY: "sk_test_sin_red",
  STRIPE_WEBHOOK_SECRET: "whsec_secreto_de_prueba_de_aislamiento",
  STRIPE_PRICE_FULL: "price_aislamiento_full",
  STRIPE_PRICE_STUDENT: "price_aislamiento_student",
} as const;

/** CI arranca la app sin Stripe y no lo va a tener (el código se retira en
 * V8). Los casos que dependen de eso se saltan donde la app sí lo tiene, y el
 * nombre del salto lo dice. Los tests leen el mismo `.env.local` que la app. */
export const IS_APP_WITHOUT_STRIPE = !isStripeConfigured(process.env);
export const STRIPE_SKIP_REASON =
  "saltado: la app tiene Stripe y estos casos sólo valen sin él";

/** Lo que responde un endpoint de pagos sin Stripe. */
export const STRIPE_REFUSAL = {
  status: 503,
  proof: "stripe_not_configured",
} as const;

async function countStripeEvents(service: SupabaseClient): Promise<number> {
  const { count, error } = await withSupabaseRetry(
    `contar ${STRIPE_EVENTS_TABLE}`,
    () =>
      service
        .from(STRIPE_EVENTS_TABLE)
        .select("*", { count: "exact", head: true }),
  );
  // Con `head` el error llega sin cuerpo: sin cuenta es que algo falló.
  if (error || count === null) {
    throw new Error(
      `No se pudo contar ${STRIPE_EVENTS_TABLE}: ${error?.message ?? "sin cuenta"}`,
    );
  }
  return count;
}

function readClubPayments(
  service: SupabaseClient,
  clubs: readonly TestClub[],
): Promise<readonly (readonly Row[])[]> {
  return Promise.all(
    clubs.map((club) =>
      readRowsAsService(service, PAYMENTS_TABLE, {
        column: "club_id",
        value: club.id,
      }),
    ),
  );
}

/** `expectNothingWritten` con los pagos de esos clubes, que la vigilancia
 * común no mira. */
export async function expectNoPaymentChanges<Result>(
  service: SupabaseClient,
  clubs: readonly TestClub[],
  attack: () => Promise<Result>,
): Promise<Result> {
  const paymentsBefore = await readClubPayments(service, clubs);
  const result = await expectNothingWritten(service, clubs, attack);
  expect(
    await readClubPayments(service, clubs),
    "el ataque cambió pagos",
  ).toEqual(paymentsBefore);
  return result;
}

/** `expectNoPaymentChanges`, y además ningún evento de Stripe apuntado. */
export async function expectPaymentsUntouched<Result>(
  service: SupabaseClient,
  clubs: readonly TestClub[],
  attack: () => Promise<Result>,
): Promise<Result> {
  const eventsBefore = await countStripeEvents(service);
  const result = await expectNoPaymentChanges(service, clubs, attack);
  expect(
    await countStripeEvents(service),
    "el ataque apuntó un evento de Stripe",
  ).toBe(eventsBefore);
  return result;
}

/** Corre `run` con las llaves de mentira en `process.env`, para llamar a un
 * handler dentro del proceso del test, y lo deja como estaba. No se anida ni
 * se corre a la vez que otra: cada una guarda el `process.env` que encuentra,
 * y dos solapadas podrían dejar puestas las llaves de mentira. */
export async function withFakeStripeEnv<Result>(
  run: () => Promise<Result>,
): Promise<Result> {
  const original = { ...process.env };
  process.env = { ...original, ...FAKE_STRIPE_ENV };
  try {
    return await run();
  } finally {
    process.env = original;
  }
}

export type LevyPurchase = {
  readonly club: TestClub;
  readonly userId: string;
  readonly productId: string;
  readonly quantity: number;
};

export const LEVY_UNIT_CENTS = 3_000;

/** Siembra compras de un extra y devuelve sus ids. La descripción lleva el
 * marcador del club: si sale en una respuesta al otro, es una fuga. */
export async function seedLevyPurchases(
  service: SupabaseClient,
  purchases: readonly LevyPurchase[],
): Promise<readonly string[]> {
  const rows = purchases.map(({ club, userId, productId, quantity }) => ({
    id: randomUUID(),
    club_id: club.id,
    user_id: userId,
    stripe_charge_id: `ch_isolation_levy_${randomUUID()}`,
    stripe_product_id: productId,
    amount_cents: LEVY_UNIT_CENTS * quantity,
    currency: "aud",
    description: `Extra ${club.marker}`,
    status: "paid",
    paid_at: new Date().toISOString(),
    quantity,
  }));
  const failure = await describeSupabaseFailure(
    "sembrar compras de extras",
    () => service.from(PAYMENTS_TABLE).insert(rows),
  );
  if (failure !== null) {
    throw new Error(`No se pudo sembrar compras de extras: ${failure}`);
  }
  return rows.map(({ id }) => id);
}

export async function removePayments(
  service: SupabaseClient,
  ids: readonly string[],
): Promise<void> {
  const failure = await describeSupabaseFailure("borrar las compras", () =>
    service
      .from(PAYMENTS_TABLE)
      .delete()
      .in("id", [...ids]),
  );
  if (failure !== null) {
    throw new Error(`No se pudo borrar las compras sembradas: ${failure}`);
  }
}
