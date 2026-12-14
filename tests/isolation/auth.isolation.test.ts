// @vitest-environment node
import { randomUUID } from "node:crypto";
import { setTimeout as wait } from "node:timers/promises";
import {
  afterAll,
  beforeAll,
  describe,
  expect,
  it,
  type TestContext,
} from "vitest";
import { hashRegistrationSubject } from "@/lib/auth/supabase-registration-request-log";
import { hashEmailForRequestLog } from "@/lib/auth/supabase-email-request-log";
import { createServiceRoleClient } from "@/lib/supabase/service-client";
import {
  type ApiAnswer,
  type ApiRequest,
  ask,
  ATTACKERS,
  type AttackerKey,
  clientOf,
  dataOf,
  expectClubsIntact,
  expectedStatus,
  expectNoTraceOf,
  expectSameAnswerAsUnknown,
  expectUnchangedByNewClub,
} from "../support/cross-club-attack";
import { readRowsAsService } from "../support/direct-session";
import { runWithCleanup } from "../support/run-with-cleanup";
import { describeSupabaseFailure } from "../support/supabase-retry";
import { createAppClient } from "../support/two-clubs-app-client";
import { describeWithTwoClubs } from "../support/two-clubs-context";

/** Las cuentas de B, atacadas por la API con sesión de A y sin sesión (#11).
 *
 * Los endpoints sin sesión resuelven hoy el club por `DEFAULT_CLUB_SLUG`, así
 * que sus filas caen en el club sembrado. Aquí sólo se comprueba que no
 * revelan ni tocan nada de B. */

const AUTH = "/api/v1/auth";
const ACCOUNT = `${AUTH}/account`;
const SESSION = `${AUTH}/session`;
const PASSWORD = "bajoelagua-de-prueba";
/** El registro contesta antes de crear la cuenta. Es lo que se espera a que
 * termine antes de mirar la base. */
const AFTER_RESPONSE_GRACE_MS = 1_000;
const MINOR_AGE_YEARS = 12;

/** Un correo que nadie tiene y que la app da por bueno, pero que Supabase Auth
 * rechaza por largo: pedir el registro con él no deja una identidad nueva, que
 * contaría como usuario del mes (#415). La respuesta sale antes de intentarlo. */
function unknownEmail(): string {
  return `${"x".repeat(250)}-${randomUUID()}@example.test`;
}

describeWithTwoClubs("auth", ({ clubs, appUrl }) => {
  const service = createServiceRoleClient(process.env);
  const { a, b } = clubs;
  const asMemberOfA = (key: AttackerKey) => clientOf(appUrl, a, key);
  const anonymous = asMemberOfA("anonymous");
  const foreign = b.members.player;

  /** Abre una sesión aparte de la que comparte la corrida, y devuelve su
   * cabecera `Cookie`. */
  async function openOwnSession(): Promise<string> {
    const { email, password } = a.members.player;
    const response = await createAppClient(appUrl, null)(SESSION, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email, password }),
    });
    expect(response.status).toBe(200);
    return response.headers
      .getSetCookie()
      .map((cookie) => cookie.split(";")[0])
      .join("; ");
  }

  describe("account · listados", () => {
    it.each(ATTACKERS)(
      "GET no enseña nada de B al $attacker de A, ni con su id en la dirección",
      async ({ key, attacker }) => {
        const own = await ask(asMemberOfA(key), {
          method: "GET",
          path: ACCOUNT,
        });

        const answer = await expectSameAnswerAsUnknown(asMemberOfA(key), {
          attacker,
          foreign: foreign.userId,
          requestFor: (userId) => ({
            method: "GET",
            path: `${ACCOUNT}?userId=${userId}`,
          }),
        });

        expect(answer).toEqual(own);
        expect(answer.status).toBe(expectedStatus(key, 200));
        expectNoTraceOf(b, answer, `GET ${ACCOUNT} como ${attacker}`);
      },
    );

    it("un club recién creado no cambia la cuenta de A", async () => {
      await expectUnchangedByNewClub([
        {
          client: asMemberOfA("player"),
          request: { method: "GET", path: ACCOUNT },
        },
      ]);
    });
  });

  describe("account · identificador de otro club en el cuerpo", () => {
    let foreignMemberId: string;

    beforeAll(async () => {
      const [row] = await readRowsAsService(service, "members", {
        column: "user_id",
        value: foreign.userId,
      });
      if (row === undefined) {
        throw new Error(`la Player de ${b.name} no tiene ficha de socia`);
      }
      foreignMemberId = String(row.id);
    });

    const attackWith = (
      path: string,
      values: Readonly<Record<string, unknown>>,
    ): ApiRequest => ({
      method: path === ACCOUNT ? "PATCH" : "POST",
      path,
      body: {
        ...values,
        userId: foreign.userId,
        memberId: foreignMemberId,
        clubId: b.id,
      },
    });
    const completion = { country: "NZ", dateOfBirth: "1990-01-01" };
    const consent = {
      guardianName: `Tutora ${a.marker}`,
      guardianEmail: "tutora@example.test",
      consent: true,
    };

    it.each(
      [
        { name: "PATCH account", path: ACCOUNT, values: completion },
        {
          name: "POST account/guardian-consent",
          path: `${ACCOUNT}/guardian-consent`,
          values: consent,
        },
      ].flatMap((attack) =>
        ATTACKERS.map((attacker) => ({ ...attack, ...attacker })),
      ),
    )(
      "$name con los datos de B no cambia nada como $attacker de A",
      async ({ key, attacker, name, path, values }) => {
        const answer = await expectClubsIntact(service, [a, b], () =>
          ask(asMemberOfA(key), attackWith(path, values)),
        );

        // 409: la cuenta de quien llama ya está completa.
        expect(answer.status, answer.body).toBe(expectedStatus(key, 409));
        expectNoTraceOf(b, answer, `${name} como ${attacker}`);
      },
    );

    /** Con la cuenta completa, los dos endpoints contestan antes de escribir.
     * Deja a la Player de A a medio registrar para que sí escriban, y la
     * devuelve como estaba con lo que el intento dejó en su bitácora. */
    async function withIncompletePlayer(
      profile: Readonly<Record<string, unknown>>,
      attack: (cookieHeader: string) => Promise<void>,
    ): Promise<void> {
      const { userId } = a.members.player;
      const updatePlayer = (values: Readonly<Record<string, unknown>>) =>
        describeSupabaseFailure("cambiar a la Player de A", () =>
          service.from("members").update(values).eq("user_id", userId),
        );
      const [original] = await readRowsAsService(service, "members", {
        column: "user_id",
        value: userId,
      });

      // La frontera recuerda el estado de cada sesión 30 segundos. Con una
      // propia, los demás tests no heredan el de este.
      const cookieHeader = await openOwnSession();
      await runWithCleanup(
        async () => {
          expect(
            await updatePlayer({ account_status: "incomplete", ...profile }),
          ).toBeNull();
          await attack(cookieHeader);
        },
        async () => {
          const auditFailure = await describeSupabaseFailure(
            "borrar la bitácora del consentimiento",
            () =>
              service
                .from("audit_log")
                .delete()
                .eq("club_id", a.id)
                .eq("action", "auth.guardian_consent_recorded"),
          );
          return (await updatePlayer(original ?? {})) ?? auditFailure;
        },
        "No se pudo devolver a la Player de A como estaba",
      );
    }

    it("PATCH account completa a quien llama y deja igual al socio de B que nombra", async () => {
      await withIncompletePlayer(
        { country: null, date_of_birth: null },
        async (cookieHeader) => {
          const answer = await expectClubsIntact(service, [b], () =>
            ask(
              createAppClient(appUrl, cookieHeader),
              attackWith(ACCOUNT, completion),
            ),
          );

          expect(dataOf(answer)).toEqual({
            accountStatus: "active",
            pending: [],
          });
          const [own] = await readRowsAsService(service, "members", {
            column: "user_id",
            value: a.members.player.userId,
          });
          expect(own).toMatchObject({
            country: completion.country,
            date_of_birth: completion.dateOfBirth,
          });
        },
      );
    });

    it("POST account/guardian-consent firma por quien llama y deja igual al socio de B que nombra", async () => {
      const birthYear = new Date().getUTCFullYear() - MINOR_AGE_YEARS;
      await withIncompletePlayer(
        { date_of_birth: `${birthYear}-01-01` },
        async (cookieHeader) => {
          const answer = await expectClubsIntact(service, [b], () =>
            ask(
              createAppClient(appUrl, cookieHeader),
              attackWith(`${ACCOUNT}/guardian-consent`, consent),
            ),
          );

          expect(dataOf(answer)).toEqual({
            accountStatus: "active",
            pending: [],
          });
          const [own] = await readRowsAsService(service, "members", {
            column: "user_id",
            value: a.members.player.userId,
          });
          expect(own).toMatchObject({ guardian_name: consent.guardianName });
        },
      );
    });
  });

  describe("sin sesión · correo de un socio de otro club", () => {
    /** Un cubo de IP por petición: el límite del registro se cuenta por IP y
     * no es lo que se prueba. */
    const buckets: string[] = [];
    const newBucket = (): string => {
      const bucket = `isolation-${randomUUID()}`;
      buckets.push(bucket);
      return bucket;
    };
    const unknown = unknownEmail();
    const emails = [foreign.email, unknown];

    /** Borra del club sembrado los intentos que anotó este archivo. Los
     * correos de la reserva se repiten entre corridas y agotarían su cupo.
     * Quedan unas cinco filas por corrida en `email_send_requests`, que nadie
     * puede borrar: contra una base compartida gastan el tope diario. */
    async function forgetAttempts(): Promise<void> {
      const secret = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
      const subjectHashes = [
        ...emails.map((value) =>
          hashRegistrationSubject({ kind: "email", value }, secret),
        ),
        ...buckets.map((value) =>
          hashRegistrationSubject({ kind: "ip", value }, secret),
        ),
      ];
      const emailHashes = emails.map(hashEmailForRequestLog);
      const failures = [
        await describeSupabaseFailure("borrar registration_requests", () =>
          service
            .from("registration_requests")
            .delete()
            .in("subject_hash", subjectHashes),
        ),
        await describeSupabaseFailure(
          "borrar confirmation_email_requests",
          () =>
            service
              .from("confirmation_email_requests")
              .delete()
              .in("email_hash", emailHashes),
        ),
        await describeSupabaseFailure("borrar password_recovery_requests", () =>
          service
            .from("password_recovery_requests")
            .delete()
            .in("email_hash", emailHashes),
        ),
      ];
      expect(failures).toEqual([null, null, null]);
    }

    beforeAll(forgetAttempts);
    afterAll(forgetAttempts);

    const registrationOf = (email: string): ApiRequest => ({
      method: "POST",
      path: `${AUTH}/register`,
      headers: { "x-forwarded-for": newBucket() },
      body: {
        email,
        fullName: "Visitante de prueba",
        country: "AU",
        password: PASSWORD,
        dateOfBirth: "1990-01-01",
      },
    });

    /** Sin proveedor de correo, la app contesta antes de mirar la base, y que
     * las dos respuestas sean iguales no prueba nada. En CI no se salta: el
     * test falla. */
    function skipWithoutEmailProvider(
      context: TestContext,
      isUnavailable: boolean,
    ): void {
      if (isUnavailable && (process.env.CI ?? "") === "") {
        context.skip(
          'arranca la app con NODE_OPTIONS="--require ./tests/support/fake-email-provider.cjs"',
        );
      }
    }

    async function attackByEmail(
      requestFor: (email: string) => ApiRequest,
    ): Promise<ApiAnswer> {
      return expectClubsIntact(service, [a, b], async () => {
        const answer = await expectSameAnswerAsUnknown(anonymous, {
          attacker: "visitante sin sesión",
          foreign: foreign.email,
          unknown,
          requestFor,
        });
        await wait(AFTER_RESPONSE_GRACE_MS);
        return answer;
      });
    }

    it("POST register contesta igual que a un correo desconocido", async () => {
      const answer = await attackByEmail(registrationOf);

      expect(answer.status, answer.body).toBe(200);
      expectNoTraceOf(b, answer, `POST ${AUTH}/register`);
    });

    it("POST register no le cambia la contraseña al socio de B", async () => {
      const signIn = (password: string) =>
        ask(anonymous, {
          method: "POST",
          path: SESSION,
          body: { email: foreign.email, password },
        });

      await ask(anonymous, registrationOf(foreign.email));
      await wait(AFTER_RESPONSE_GRACE_MS);

      expect((await signIn(PASSWORD)).status).toBe(401);
      expect((await signIn(foreign.password)).status).toBe(200);
    });

    it("POST confirmation-email contesta igual que a un correo desconocido", async (context) => {
      const answer = await attackByEmail((email) => ({
        method: "POST",
        path: `${AUTH}/confirmation-email`,
        body: { email },
      }));

      skipWithoutEmailProvider(
        context,
        answer.body.includes("email_unavailable"),
      );
      expect(answer.status, answer.body).toBe(200);
      expect(answer.body).toContain("confirmation_pending");
      expectNoTraceOf(b, answer, `POST ${AUTH}/confirmation-email`);
    });

    it("POST password-recovery contesta igual que a un correo desconocido", async (context) => {
      const answer = await attackByEmail((email) => ({
        method: "POST",
        path: `${AUTH}/password-recovery`,
        body: { email },
      }));

      skipWithoutEmailProvider(context, answer.status === 503);
      expect(answer.status, answer.body).toBe(200);
      expectNoTraceOf(b, answer, `POST ${AUTH}/password-recovery`);
    });

    it("POST session con otra contraseña contesta igual que a un correo desconocido", async () => {
      const answer = await attackByEmail((email) => ({
        method: "POST",
        path: SESSION,
        body: { email, password: PASSWORD },
      }));

      expect(answer.status, answer.body).toBe(401);
      expectNoTraceOf(b, answer, `POST ${SESSION}`);
    });
  });

  describe("password-reset · identificador de otro club en el cuerpo", () => {
    it.each(ATTACKERS)(
      "POST con el id de un socio de B como enlace responde como a uno inventado al $attacker de A",
      async ({ key, attacker }) => {
        const answer = await expectClubsIntact(service, [a, b], () =>
          expectSameAnswerAsUnknown(asMemberOfA(key), {
            attacker,
            foreign: foreign.userId,
            requestFor: (tokenHash) => ({
              method: "POST",
              path: `${AUTH}/password-reset`,
              body: { tokenHash, password: PASSWORD },
            }),
          }),
        );

        expect(answer.status, answer.body).toBe(410);
      },
    );
  });

  describe("session", () => {
    it("POST con las credenciales de un socio de A no enseña nada de B", async () => {
      const { email, password } = a.members.player;

      const answer = await ask(anonymous, {
        method: "POST",
        path: SESSION,
        body: { email, password },
      });

      expect(answer.status).toBe(200);
      expectNoTraceOf(b, answer, `POST ${SESSION}`);
    });

    it("DELETE cierra la sesión de quien llama y deja abierta la del socio de B", async () => {
      const ownSession = createAppClient(appUrl, await openOwnSession());

      const answer = await ask(ownSession, {
        method: "DELETE",
        path: `${SESSION}?userId=${foreign.userId}`,
      });

      expect(answer.status).toBe(200);
      const asForeign = clientOf(appUrl, b, "player");
      const account = { method: "GET", path: ACCOUNT } as const;
      expect((await ask(ownSession, account)).status).toBe(401);
      expect((await ask(asForeign, account)).status).toBe(200);
    });
  });
});
