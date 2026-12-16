import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { expect } from "vitest";
import { readRowsAsService, type Row } from "./direct-session";
import type { HttpMethod } from "./isolation-inventory";
import { createRunId } from "./test-member-pool";
import { type TestClub, withEmptyTestClub } from "./two-clubs";
import { type AppClient, createAppClient } from "./two-clubs-app-client";
import { CLUB_MEMBERS, type ClubMemberKey } from "./two-clubs-dataset";
import { createTwoClubsDependencies } from "./two-clubs-dependencies";

/** Los ataques de un socio de A contra lo de B por la API (#11). */

export type AttackerKey = ClubMemberKey | "anonymous";

/** Cada rol de A, un socio suyo de baja y quien no tiene sesión. */
export const ATTACKERS: readonly {
  readonly key: AttackerKey;
  readonly attacker: string;
}[] = [
  ...CLUB_MEMBERS.map(({ key, role, isActive }) => ({
    key,
    attacker: isActive ? role : `${role} de baja`,
  })),
  { key: "anonymous", attacker: "visitante sin sesión" },
];

export const ACTIVE_ATTACKERS = ATTACKERS.filter(
  ({ key }) => key !== "inactive" && key !== "anonymous",
);
/** Los que no pasan de la frontera: siempre 401. */
export const OUTSIDERS = ATTACKERS.filter(
  ({ key }) => key === "inactive" || key === "anonymous",
);

/** 401 a quien no pasa de la frontera, 403 al rol que no alcanza la ruta y
 * `reached` a los demás. Sin `reachableBy`, la alcanzan todos los activos. */
export function expectedStatus(
  key: AttackerKey,
  reached: number,
  reachableBy?: readonly AttackerKey[],
): number {
  if (OUTSIDERS.some((outsider) => outsider.key === key)) {
    return 401;
  }
  return reachableBy === undefined || reachableBy.includes(key) ? reached : 403;
}

/** El identificador de una fila del club. Lanza si no hay ninguna: atacar con
 * un id vacío respondería como uno inventado sin haber probado nada. */
export async function findSeededId(
  service: SupabaseClient,
  table: string,
  club: TestClub,
): Promise<string> {
  const [row] = await readRowsAsService(service, table, {
    column: "club_id",
    value: club.id,
  });
  if (row === undefined) {
    throw new Error(
      `${table} no tiene filas de ${club.name}: no hay qué atacar`,
    );
  }
  return String(row.id);
}

export function clientOf(
  appUrl: string,
  club: TestClub,
  key: AttackerKey,
): AppClient {
  return createAppClient(
    appUrl,
    key === "anonymous" ? null : club.members[key].cookieHeader,
  );
}

export type ApiRequest = {
  readonly method: HttpMethod;
  readonly path: string;
  /** Un objeto viaja como JSON; los bytes, tal cual. */
  readonly body?: Readonly<Record<string, unknown>> | Uint8Array<ArrayBuffer>;
  readonly headers?: Readonly<Record<string, string>>;
};

export type ApiAnswer = { readonly status: number; readonly body: string };

function encodeBody(body: ApiRequest["body"]): RequestInit["body"] {
  return body === undefined || body instanceof Uint8Array
    ? body
    : JSON.stringify(body);
}

export async function ask(
  client: AppClient,
  { method, path, body, headers }: ApiRequest,
): Promise<ApiAnswer> {
  const response = await client(path, {
    method,
    headers: { "content-type": "application/json", ...headers },
    body: encodeBody(body),
  });
  return { status: response.status, body: await response.text() };
}

/** Los datos de una respuesta correcta. */
export function dataOf<Data>(answer: ApiAnswer): Data {
  expect(answer.status, answer.body).toBeLessThan(300);
  return (JSON.parse(answer.body) as { data: Data }).data;
}

/** Todo lo que delata a un club: su marcador, sus identificadores y los
 * correos de sus socios. */
function tracesOf(club: TestClub): readonly string[] {
  return [
    club.marker,
    club.id,
    ...Object.values(club.members).flatMap(({ userId, email }) => [
      userId,
      email,
    ]),
  ];
}

/** Afirma que en la respuesta no hay nada de `club`. `attack` es quién pidió
 * qué, y sale en el fallo. */
export function expectNoTraceOf(
  club: TestClub,
  answer: ApiAnswer,
  attack: string,
): void {
  const found = tracesOf(club).filter((trace) => answer.body.includes(trace));
  expect(found, `${attack}: apareció algo de ${club.name}`).toEqual([]);
}

/** Pide lo mismo con un identificador de B y con uno inventado, y afirma que
 * las dos respuestas son idénticas. Algunas devuelven el identificador que
 * recibieron: eso ya lo sabía quien atacó, así que no cuenta. */
export async function expectSameAnswerAsUnknown(
  client: AppClient,
  attack: {
    readonly attacker: string;
    readonly foreign: string;
    readonly unknown?: string;
    readonly requestFor: (value: string) => ApiRequest;
  },
): Promise<ApiAnswer> {
  const { attacker, foreign, unknown = randomUUID(), requestFor } = attack;
  const askWith = async (value: string): Promise<ApiAnswer> => {
    const { status, body } = await ask(client, requestFor(value));
    return { status, body: body.replaceAll(value, "<lo enviado>") };
  };
  const foreignAnswer = await askWith(foreign);
  const unknownAnswer = await askWith(unknown);

  const { method, path } = requestFor(foreign);
  expect(
    foreignAnswer,
    `${method} ${path} como ${attacker}: lo de B no responde igual que algo inventado`,
  ).toEqual(unknownAnswer);
  return foreignAnswer;
}

/** Lo que estos endpoints podrían tocar: las filas que cambian, la bitácora,
 * los avisos y los cupos de correo. */
const WATCHED_TABLES = [
  "members",
  "memberships",
  "role_requests",
  "groups",
  "group_memberships",
  "club_positions",
  "audit_log",
  "notifications",
  "confirmation_email_requests",
  "email_send_requests",
  "password_recovery_requests",
  "registration_requests",
] as const;

type ClubSnapshot = Readonly<Record<string, readonly Row[]>>;

async function snapshot(
  service: SupabaseClient,
  club: TestClub,
): Promise<ClubSnapshot> {
  const tables = await Promise.all(
    WATCHED_TABLES.map(
      async (table) =>
        [
          table,
          await readRowsAsService(service, table, {
            column: "club_id",
            value: club.id,
          }),
        ] as const,
    ),
  );
  return Object.fromEntries(tables);
}

/** Corre un ataque y afirma que en esos clubes no cambió ni nació ninguna
 * fila. */
export async function expectClubsIntact<Result>(
  service: SupabaseClient,
  clubs: readonly TestClub[],
  attack: () => Promise<Result>,
): Promise<Result> {
  const readAll = () =>
    Promise.all(clubs.map((club) => snapshot(service, club)));
  const before = await readAll();
  const result = await attack();
  expect(await readAll(), "el ataque cambió filas de la base").toEqual(before);
  return result;
}

/** Corre un ataque y afirma que lo único que cambió es un envío más en el cupo
 * de correos de `spender`. Es lo que gasta un alta normal: si una fingida no lo
 * gastara, el cupo delataría que el correo tiene cuenta en otro club (#31). */
export async function expectOnlyOneEmailRequestSpent<Result>(
  service: SupabaseClient,
  {
    spender,
    intact,
  }: { readonly spender: TestClub; readonly intact: TestClub },
  attack: () => Promise<Result>,
): Promise<Result> {
  const before = await snapshot(service, spender);
  const result = await expectClubsIntact(service, [intact], attack);
  const after = await snapshot(service, spender);

  const { email_send_requests: requestsBefore = [], ...restBefore } = before;
  const { email_send_requests: requestsAfter = [], ...restAfter } = after;
  expect(restAfter, `el ataque cambió filas de ${spender.name}`).toEqual(
    restBefore,
  );
  expect(requestsAfter).toEqual(expect.arrayContaining([...requestsBefore]));
  expect(
    requestsAfter,
    `el ataque no gastó justo un envío del cupo de ${spender.name}`,
  ).toHaveLength(requestsBefore.length + 1);
  return result;
}

/** Afirma que esos listados no cambian al nacer otro club vacío. */
export async function expectUnchangedByNewClub(
  listings: readonly {
    readonly client: AppClient;
    readonly request: ApiRequest;
  }[],
): Promise<void> {
  const askAll = () =>
    Promise.all(listings.map(({ client, request }) => ask(client, request)));
  const before = await askAll();
  expect(before.filter(({ status }) => status !== 200)).toEqual([]);

  const after = await withEmptyTestClub(
    createTwoClubsDependencies(process.env, createRunId()),
    askAll,
  );

  expect(after).toEqual(before);
}
