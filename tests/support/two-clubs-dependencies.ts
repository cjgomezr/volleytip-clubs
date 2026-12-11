import { SUPABASE_URL_ENV } from "@/lib/supabase/config";
import { createServiceRoleClient } from "@/lib/supabase/service-client";
import { createSessionClient } from "@/lib/supabase/session-client";
import { runLocalPsql } from "../../scripts/load-test/local-database";
import { withSupabaseRetry } from "./supabase-retry";
import { createSupabaseTestMemberPool } from "./supabase-test-member-pool";
import type { PooledMember } from "./test-member-pool";
import type { TwoClubsDependencies } from "./two-clubs";

type Environment = Readonly<Record<string, string | undefined>>;

const LOCAL_HOSTNAMES: readonly string[] = ["127.0.0.1", "localhost"];
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

function isLocalSupabase(env: Environment): boolean {
  const url = env[SUPABASE_URL_ENV];
  return url !== undefined && LOCAL_HOSTNAMES.includes(new URL(url).hostname);
}

/** Abre la sesión con el mismo cliente que usa la app, que sabe qué cookies
 * espera. */
async function openSession(
  env: Environment,
  { email, password }: PooledMember,
): Promise<string> {
  const session = createSessionClient(env, []);
  if (session.kind === "unconfigured") {
    throw new Error(
      `Faltan variables de entorno para abrir la sesión de prueba: ${session.missingKeys.join(", ")}`,
    );
  }
  const { error } = await withSupabaseRetry(
    "abrir la sesión de un miembro de prueba",
    () => session.client.auth.signInWithPassword({ email, password }),
  );
  if (error) {
    throw new Error(`No se pudo abrir la sesión de ${email}: ${error.message}`);
  }
  const { cookies } = session.recorder.recorded();
  if (cookies.length === 0) {
    throw new Error(`La sesión de ${email} no dejó ninguna cookie.`);
  }
  return cookies.map(({ name, value }) => `${name}=${value}`).join("; ");
}

/** La llave de servicio no puede borrar `directory_email_sends`: la migración
 * 0059 se lo quita a propósito. En el Supabase local lo hace el dueño de la
 * base, por `psql` dentro de su contenedor. */
async function removeLocalDirectoryEmailSends(
  clubIds: readonly string[],
): Promise<void> {
  const literals = clubIds.map((id) => {
    if (!UUID.test(id)) {
      throw new Error(`"${id}" no es el id de un club`);
    }
    return `'${id}'`;
  });
  await runLocalPsql(
    `delete from public.directory_email_sends where club_id in (${literals.join(", ")});`,
    { singleTransaction: true },
  );
}

export function createTwoClubsDependencies(
  env: Environment,
  runId: string,
): TwoClubsDependencies {
  const client = createServiceRoleClient(env);
  return {
    client,
    pool: createSupabaseTestMemberPool(client, runId),
    runId,
    now: () => new Date(),
    openSession: (member) => openSession(env, member),
    // En `volleytip-clubs-dev` no hay quien la borre, así que no se siembra.
    directoryEmailSends: isLocalSupabase(env)
      ? { remove: removeLocalDirectoryEmailSends }
      : null,
  };
}
