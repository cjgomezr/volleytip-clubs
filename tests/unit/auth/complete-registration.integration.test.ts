import { expect, it } from "vitest";
import {
  type AccountCompletionGateways,
  completeRegistration,
  describeAccountCompletion,
} from "@/lib/auth/complete-registration";
import {
  DEFAULT_CLUB_SLUG,
  createSupabaseAuthGateways,
} from "@/lib/auth/supabase-auth-gateways";
import { readSessionState } from "@/lib/auth/session-reader";
import {
  RLS_NETWORK_TEST_TIMEOUT_MS,
  type ServiceRoleClient,
  createRlsClient,
  createServiceRoleTestClient,
  describeRls,
  withTestUser,
} from "../../support/rls";

/**
 * Completar el registro contra `volleytip-clubs-dev` con los adaptadores de verdad.
 *
 * Es lo que comprueba dos cosas que ningún doble puede decir: que la fila pasa
 * de verdad a `active` en la base, y que el socio NO puede escribir esa fila
 * él mismo. Lo segundo es el motivo de que la escritura la haga el servidor
 * con la llave de servicio: `0003_members.sql` no le concede a `authenticated`
 * ningún privilegio de escritura, para que `role` y `account_status` no los
 * pueda mover el dueño de la fila (AC-039).
 */

const MEMBERS_TABLE = "members";

function realGateways(): AccountCompletionGateways {
  const wiring = createSupabaseAuthGateways(process.env);
  if (wiring.kind === "unconfigured") {
    throw new Error(
      `Faltan variables de entorno: ${wiring.missingKeys.join(", ")}`,
    );
  }
  return {
    accounts: wiring.gateways.accounts,
    identities: wiring.gateways.identities,
  };
}

type SeededMember = {
  readonly userId: string;
  readonly email: string;
  readonly password: string;
};

/** Un socio con el correo ya confirmado y la fila a medias, que es el caso que
 * este ticket resuelve: le falta un dato y sigue `incomplete`. */
async function withIncompleteMember<T>(
  serviceClient: ServiceRoleClient,
  columns: Readonly<Record<string, string | null>>,
  run: (member: SeededMember) => Promise<T>,
): Promise<T> {
  const { data: club, error: clubError } = await serviceClient.client
    .from("clubs")
    .select("id")
    .eq("slug", DEFAULT_CLUB_SLUG)
    .single();
  if (clubError || !club) {
    throw new Error(
      `No se pudo leer el club sembrado: ${clubError?.message ?? "sin datos"}`,
    );
  }

  return withTestUser(serviceClient, async (user) => {
    const { error } = await serviceClient.client.from(MEMBERS_TABLE).insert({
      club_id: club.id,
      user_id: user.id,
      full_name: "Socio a medias",
      email: user.email,
      account_status: "incomplete",
      ...columns,
    });
    if (error) {
      throw new Error(
        `No se pudo sembrar el socio incompleto: ${error.message}`,
      );
    }
    // La fila se va con la identidad por el `on delete cascade` de 0003.
    return run({ userId: user.id, email: user.email, password: user.password });
  });
}

async function readAccountStatus(
  serviceClient: ServiceRoleClient,
  userId: string,
): Promise<string | null> {
  const { data, error } = await serviceClient.client
    .from(MEMBERS_TABLE)
    .select("account_status")
    .eq("user_id", userId)
    .maybeSingle();
  if (error) {
    throw new Error(`No se pudo leer el socio de prueba: ${error.message}`);
  }
  return data === null ? null : (data.account_status as string);
}

type MembershipRow = { readonly plan: string | null; readonly status: string };

async function readMemberships(
  serviceClient: ServiceRoleClient,
  userId: string,
): Promise<readonly MembershipRow[]> {
  const { data, error } = await serviceClient.client
    .from("memberships")
    .select("plan, status")
    .eq("user_id", userId);
  if (error) {
    throw new Error(`No se pudo leer la membresía de prueba: ${error.message}`);
  }
  return data as MembershipRow[];
}

async function seedMembership(
  serviceClient: ServiceRoleClient,
  userId: string,
  membership: MembershipRow,
): Promise<void> {
  const { data: member, error: memberError } = await serviceClient.client
    .from(MEMBERS_TABLE)
    .select("club_id")
    .eq("user_id", userId)
    .single();
  if (memberError) {
    throw new Error(
      `No se pudo leer el socio de prueba: ${memberError.message}`,
    );
  }
  const { error } = await serviceClient.client
    .from("memberships")
    .insert({ user_id: userId, club_id: member.club_id, ...membership });
  if (error) {
    throw new Error(`No se pudo sembrar la membresía: ${error.message}`);
  }
}

describeRls("completar registro contra volleytip-clubs-dev", () => {
  it(
    "al activar la cuenta crea su membresía pending y sin plan",
    async () => {
      const serviceClient = createServiceRoleTestClient(process.env);
      const gateways = realGateways();

      await withIncompleteMember(
        serviceClient,
        {
          country: "AU",
          date_of_birth: null,
          membership_type: null,
        },
        async (member) => {
          await completeRegistration(gateways, {
            userId: member.userId,
            values: { dateOfBirth: "1994-03-02" },
            now: new Date(),
          });

          await expect(
            readMemberships(serviceClient, member.userId),
          ).resolves.toEqual([{ plan: null, status: "pending" }]);
        },
      );
    },
    RLS_NETWORK_TEST_TIMEOUT_MS,
  );

  it(
    "a quien eligió plan en el registro antes de D8 se lo conserva al activar",
    async () => {
      const serviceClient = createServiceRoleTestClient(process.env);
      const gateways = realGateways();

      await withIncompleteMember(
        serviceClient,
        {
          country: null,
          date_of_birth: "1994-03-02",
          membership_type: "Student",
        },
        async (member) => {
          // Lo que deja `0050` a un socio a medias que eligió tipo en el registro
          // viejo después del relleno: la fila lo tiene y la membresía no.
          await seedMembership(serviceClient, member.userId, {
            plan: null,
            status: "pending",
          });

          await completeRegistration(gateways, {
            userId: member.userId,
            values: { country: "AU" },
            now: new Date(),
          });

          await expect(
            readMemberships(serviceClient, member.userId),
          ).resolves.toEqual([{ plan: "Student", status: "pending" }]);
        },
      );
    },
    RLS_NETWORK_TEST_TIMEOUT_MS,
  );

  it(
    "activar a quien ya tenía membresía no la duplica ni la resetea",
    async () => {
      const serviceClient = createServiceRoleTestClient(process.env);
      const gateways = realGateways();

      await withIncompleteMember(
        serviceClient,
        {
          country: "AU",
          date_of_birth: "1994-03-02",
          membership_type: "Full",
        },
        async (member) => {
          // La que le dio el relleno de 0050, ya movida por Stripe.
          await seedMembership(serviceClient, member.userId, {
            plan: "Full",
            status: "active",
          });
          const account = await gateways.accounts.findByUserId(member.userId);

          await gateways.accounts.activateMember(account!.memberId);
          await gateways.accounts.activateMember(account!.memberId);

          await expect(
            readMemberships(serviceClient, member.userId),
          ).resolves.toEqual([{ plan: "Full", status: "active" }]);
        },
      );
    },
    RLS_NETWORK_TEST_TIMEOUT_MS,
  );

  it(
    "pide sólo el dato que falta y activa la cuenta al guardarlo",
    async () => {
      const serviceClient = createServiceRoleTestClient(process.env);
      const gateways = realGateways();

      await withIncompleteMember(
        serviceClient,
        {
          country: "AU",
          date_of_birth: null,
          membership_type: null,
        },
        async (member) => {
          const before = await describeAccountCompletion(gateways, {
            userId: member.userId,
          });
          expect(before).toEqual({
            accountStatus: "incomplete",
            pending: ["dateOfBirth"],
          });

          const after = await completeRegistration(gateways, {
            userId: member.userId,
            values: { dateOfBirth: "1994-03-02" },
            now: new Date(),
          });

          expect(after).toEqual({ accountStatus: "active", pending: [] });
          await expect(
            readAccountStatus(serviceClient, member.userId),
          ).resolves.toBe("active");
        },
      );
    },
    RLS_NETWORK_TEST_TIMEOUT_MS,
  );

  // La frontera recuerda 30 segundos el estado de una sesión (#434). Leer con
  // el mismo cliente antes y después es lo que prueba que activar la cuenta
  // olvida el `incomplete` recordado.
  it(
    "deja entrar ya en su siguiente petición a quien acaba de completar el registro",
    async () => {
      const serviceClient = createServiceRoleTestClient(process.env);
      const gateways = realGateways();

      await withIncompleteMember(
        serviceClient,
        {
          country: "AU",
          date_of_birth: null,
          membership_type: null,
        },
        async (member) => {
          const { client: session } = await createRlsClient(
            {
              role: "authenticated",
              email: member.email,
              password: member.password,
            },
            process.env,
          );
          await expect(readSessionState(session)).resolves.toEqual({
            kind: "incomplete",
          });

          await completeRegistration(gateways, {
            userId: member.userId,
            values: { dateOfBirth: "1994-03-02" },
            now: new Date(),
          });

          // Recién activada, su membresía nace `pending`: entra, pero con la
          // puerta de socio cerrada hasta que pague (#453).
          await expect(readSessionState(session)).resolves.toEqual({
            kind: "active",
            role: "Player",
            membershipCurrent: false,
          });
        },
      );
    },
    RLS_NETWORK_TEST_TIMEOUT_MS,
  );

  it(
    "deja la cuenta incompleta mientras quede otro dato por dar",
    async () => {
      const serviceClient = createServiceRoleTestClient(process.env);
      const gateways = realGateways();

      await withIncompleteMember(
        serviceClient,
        { country: null, date_of_birth: null, membership_type: null },
        async (member) => {
          const after = await completeRegistration(gateways, {
            userId: member.userId,
            values: { country: "AU" },
            now: new Date(),
          });

          expect(after.accountStatus).toBe("incomplete");
          expect(after.pending).toEqual(["dateOfBirth"]);
          await expect(
            readAccountStatus(serviceClient, member.userId),
          ).resolves.toBe("incomplete");
        },
      );
    },
    RLS_NETWORK_TEST_TIMEOUT_MS,
  );

  it(
    "no deja que el socio se active él mismo escribiendo su propia fila",
    async () => {
      const serviceClient = createServiceRoleTestClient(process.env);

      await withIncompleteMember(
        serviceClient,
        {
          country: "AU",
          date_of_birth: "1994-03-02",
          membership_type: null,
        },
        async (member) => {
          const rlsClient = await createRlsClient(
            {
              role: "authenticated",
              email: member.email,
              password: member.password,
            },
            process.env,
          );

          const { error } = await rlsClient.client
            .from(MEMBERS_TABLE)
            .update({ account_status: "active", membership_type: "Full" })
            .eq("user_id", member.userId);

          // Sin privilegio de escritura la base contesta que no. Si algún día
          // esa policy se abriera, este test se pone rojo antes de que nadie
          // descubra cuentas activándose solas.
          expect(error?.message ?? "").toMatch(/permission denied/i);
          await expect(
            readAccountStatus(serviceClient, member.userId),
          ).resolves.toBe("incomplete");
        },
      );
    },
    RLS_NETWORK_TEST_TIMEOUT_MS,
  );
});
