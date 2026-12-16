import { randomUUID } from "node:crypto";
import {
  type IdentityConfirmationReader,
  MemberNotFoundError,
} from "@/lib/auth/account-activation";
import type { AccountStatus } from "@/lib/auth/account-status";
import { resendConfirmationEmail } from "@/lib/auth/confirmation-email-resend";
import type { EmailRequestLog } from "@/lib/auth/email-request-log";
import type {
  ConfirmationEmailGateway,
  IdentityCreation,
} from "@/lib/auth/register-member";
import {
  isRealCalendarDate,
  looksLikeEmail,
  validateCountryField,
} from "@/lib/auth/registration";
import type { RoleRequestMember } from "@/lib/auth/role-request";
import {
  type ClubPositionsGateway,
  type NamedPosition,
  offeredPositions,
} from "@/lib/club/club-positions";
import { hasCapability } from "@/lib/auth/roles";
import type { EmailDeliveryAvailabilityCheck } from "@/lib/email/email-delivery-availability";
import { describeErrorWithoutEmail } from "@/lib/email/redact-email";
import {
  type GroupMembersGateways,
  assignGroupMember,
} from "@/lib/groups/group-members";
import type { GroupsGateways } from "@/lib/groups/groups";
import type { Locale } from "@/lib/i18n/locale";
import {
  MemberRecordNotFoundError,
  type MemberScope,
  assertClubGroups,
  isAufNumberTooLong,
} from "./member-record";
import {
  type ExperienceLevel,
  type Gender,
  parseExperienceLevel,
  parseGender,
} from "./profile-fields";

/**
 * El alta de un miembro por un Admin y su invitación por correo (#243, RF-5
 * del PRD de E5: FR-020, FR-021, AC-011), contados sin Supabase delante.
 *
 * El miembro nace como nace quien se registra solo: Player y `incomplete`
 * (FR-083). Lo que le falta lo pide la pantalla de completar registro que ya
 * existe, y es ella la que activa la cuenta.
 *
 * La identidad nace sin contraseña y sin confirmar. El enlace de la invitación
 * es el de elegir contraseña nueva: canjearlo confirma el correo, y con la
 * contraseña elegida el miembro entra y termina su registro. Así no hace falta
 * ninguna pantalla nueva del lado del invitado.
 *
 * El correo se manda antes de responder, a diferencia del registro. Allí se
 * difiere para que lo que tarda la respuesta no delate qué direcciones tienen
 * cuenta; aquí quien llama es un Admin que ya sabe si el alta salió, y la
 * pantalla tiene que decirle si la invitación no salió para ofrecer reenviarla.
 *
 * Que una persona tenga cuenta en otro club es un dato suyo (#31, RF-9 del PRD
 * de V1). El Admin sólo se entera de que un correo ya tiene cuenta cuando es
 * de un socio de su club. Si es de otro, el alta responde como una normal y
 * no crea nada: la invitación no llegará, y eso es lo que se acepta hasta V3.
 * También gasta un envío del cupo del club, como la normal.
 *
 * Sólo el nombre y el correo son obligatorios (#861, D12 del PRD de E33): el
 * Admin a menudo no sabe el país, la posición o el AUF de alguien que acaba
 * de conocer. Lo que sí se manda tiene que valer. La posición, si va, es una
 * activa del club del Admin (#299), y el AUF va entero o no va.
 */

/** Los datos de jugador vacíos son datos que no se mandaron. */
export type NewMemberSubmission = {
  readonly fullName: string;
  readonly email: string;
  readonly country: string;
  /** El id de una posición activa del club. */
  readonly positionId: string;
  readonly experienceLevel: string;
  readonly gender: string;
  readonly aufNumber: string;
  /** YYYY-MM-DD. */
  readonly aufExpiry: string;
  readonly groupIds: readonly string[];
};

export type NewMemberField = Exclude<keyof NewMemberSubmission, "groupIds">;

export const NEW_MEMBER_ISSUE_CODES = [
  "full_name_missing",
  "email_malformed",
  "country_unknown",
  "position_unknown",
  "experience_level_unknown",
  "gender_unknown",
  "auf_number_missing",
  "auf_number_too_long",
  "auf_expiry_missing",
  "auf_expiry_not_a_date",
  "auf_expiry_before_joined",
] as const;

export type NewMemberIssueCode = (typeof NEW_MEMBER_ISSUE_CODES)[number];

export type NewMemberIssue = {
  readonly field: NewMemberField;
  readonly code: NewMemberIssueCode;
};

/** Los `reason` con los que la API distingue cada rechazo del alta y del
 * reenvío. La pantalla los lee para decir cuál. */
export const EMAIL_TAKEN_REASON = "email_taken";
export const INVITATION_NOT_PENDING_REASON = "invitation_not_pending";
export const INVITATION_NOT_SENT_REASON = "invitation_not_sent";

/** Columnas de `public.members` que escribe el alta, en snake_case porque es
 * la fila que va a la base. `joined_on` no va: su defecto es el día del club,
 * que es cuando ingresa quien se da de alta. */
export type InvitedMemberRow = {
  readonly club_id: string;
  readonly user_id: string;
  readonly full_name: string;
  readonly email: string;
  readonly country: string | null;
  readonly position_id: string | null;
  readonly experience_level: ExperienceLevel | null;
  readonly gender: Gender | null;
  /** Los dos o ninguno. */
  readonly auf_number: string | null;
  readonly auf_expiry: string | null;
  readonly role: "Player";
  readonly account_status: "incomplete";
  /** El idioma del Admin: es el único que se conoce del miembro hasta que
   * entre, y es en el que le llegan los correos (E17, RF-6). */
  readonly email_locale: Locale;
};

/** Lo que el reenvío necesita saber del miembro. */
export type Invitee = {
  readonly email: string;
  readonly accountStatus: AccountStatus;
};

export type InvitationDelivery =
  | { readonly kind: "sent" }
  /** El motivo es para el registro del servidor; nunca lleva la dirección. */
  | { readonly kind: "not_sent"; readonly reason: string };

export type CreatedMember = {
  readonly member: {
    readonly userId: string;
    readonly fullName: string;
    readonly email: string;
  };
  readonly invitation: InvitationDelivery;
};

export type MemberInvitationGateways = Pick<
  GroupMembersGateways,
  "members" | "groupMembers"
> & {
  readonly groups: Pick<GroupsGateways["groups"], "findClubGroups">;
  readonly positions: ClubPositionsGateway;
  readonly identities: IdentityConfirmationReader & {
    /** Sin contraseña y sin confirmar: la elige el miembro con el enlace. */
    createInvitedIdentity(email: string): Promise<IdentityCreation>;
    deleteIdentity(userId: string): Promise<void>;
  };
  readonly invitees: {
    insertInvitedMember(row: InvitedMemberRow): Promise<void>;
    findInvitee(scope: MemberScope): Promise<Invitee | null>;
    /** El correo llega ya en minúsculas, como se guarda. */
    findClubMemberByEmail(scope: {
      readonly clubId: string;
      readonly email: string;
    }): Promise<ExistingMember | null>;
  };
  /** Emite el enlace y manda la invitación. Tiene la forma del correo de
   * confirmación para que el reenvío use su mismo límite. */
  readonly invitationEmail: ConfirmationEmailGateway;
  readonly emailDeliveryForClub: (
    clubId: string,
  ) => EmailDeliveryAvailabilityCheck;
  /** El registro de envíos del reenvío de la confirmación: la invitación se
   * limita con él, contando por dirección. */
  readonly invitationRequestsForClub: (clubId: string) => EmailRequestLog;
};

export class MemberInvitationForbiddenError extends Error {
  constructor() {
    super(
      "Sólo un Admin puede dar de alta a un miembro o reenviarle la invitación.",
    );
    this.name = "MemberInvitationForbiddenError";
  }
}

export class NewMemberValidationError extends Error {
  readonly issues: readonly NewMemberIssue[];

  constructor(issues: readonly NewMemberIssue[]) {
    super(
      `El alta trae campos que no valen: ${issues
        .map((issue) => `${issue.field} (${issue.code})`)
        .join(", ")}.`,
    );
    this.name = "NewMemberValidationError";
    this.issues = issues;
  }
}

/** El socio del club que ya tiene un correo. Sólo lo ve un Admin, que ya ve
 * a todo el club en el Directorio (D14 del PRD de E33). */
export type ExistingMember = {
  readonly userId: string;
  readonly fullName: string;
};

/** Sólo para un correo de un socio del club: una cuenta de otro club no se
 * delata (#31). */
export class MemberEmailTakenError extends Error {
  readonly existingMember: ExistingMember;

  constructor(existingMember: ExistingMember) {
    super("Ese correo ya tiene una cuenta.");
    this.name = "MemberEmailTakenError";
    this.existingMember = existingMember;
  }
}

export class InvitationNotPendingError extends Error {
  constructor() {
    super("Ese miembro ya entró: no hay invitación que reenviar.");
    this.name = "InvitationNotPendingError";
  }
}

export class InvitationRateLimitedError extends Error {
  readonly retryAfterMinutes: number;

  constructor(retryAfterMinutes: number) {
    super(
      `Se pidieron varias invitaciones seguidas. Espera ${retryAfterMinutes} minutos antes de pedir otra.`,
    );
    this.name = "InvitationRateLimitedError";
    this.retryAfterMinutes = retryAfterMinutes;
  }
}

/** El motivo es del proveedor o del cupo, y va al registro del servidor; el
 * mensaje, que es lo que llega a quien llama, no lo repite. */
export class InvitationNotSentError extends Error {
  readonly reason: string;

  constructor(reason: string) {
    super("No se pudo mandar la invitación. Inténtalo de nuevo más tarde.");
    this.name = "InvitationNotSentError";
    this.reason = reason;
  }
}

type ValidNewMember = Omit<
  InvitedMemberRow,
  "club_id" | "user_id" | "role" | "account_status" | "email_locale"
>;

type FieldCheck = readonly [NewMemberField, NewMemberIssueCode | null];

function isBlank(value: string): boolean {
  return value.trim() === "";
}

/** Un dato de jugador vacío no se mandó; uno escrito tiene que valer. */
function optionalValueOf<Value>(
  value: string,
  parse: (value: string) => Value | null,
): Value | null {
  return isBlank(value) ? null : parse(value);
}

function checkOptional<Value>(
  value: string,
  parse: (value: string) => Value | null,
  code: NewMemberIssueCode,
): NewMemberIssueCode | null {
  return isBlank(value) || parse(value) !== null ? null : code;
}

function parseCountry(value: string): string | null {
  const country = validateCountryField(value);
  return country.ok ? country.value : null;
}

/** El AUF va entero o no va: un número sin vencimiento no dice hasta cuándo
 * vale, y un vencimiento sin número no dice de qué registro es. */
type AufPair = { readonly number: string; readonly expiry: string };

function checkAufNumber({
  number,
  expiry,
}: AufPair): NewMemberIssueCode | null {
  if (isBlank(number)) {
    return isBlank(expiry) ? null : "auf_number_missing";
  }
  return isAufNumberTooLong(number.trim()) ? "auf_number_too_long" : null;
}

function checkAufExpiry(
  { number, expiry }: AufPair,
  todayInClub: string,
): NewMemberIssueCode | null {
  if (isBlank(expiry)) {
    return isBlank(number) ? null : "auf_expiry_missing";
  }
  if (!isRealCalendarDate(expiry)) {
    return "auf_expiry_not_a_date";
  }
  // Ingresa hoy, y un registro no puede caducar antes de que la persona fuera
  // del club: la misma regla que la ficha (#242).
  return expiry < todayInClub ? "auf_expiry_before_joined" : null;
}

/** Contra qué se valida el alta: el día del club, que es el de ingreso, y
 * las posiciones que el club del Admin da a alguien nuevo, que son sus
 * activas (#299). */
export type NewMemberContext = {
  readonly todayInClub: string;
  readonly positionChoices: readonly NamedPosition[];
};

/** Opcional aunque el club ofrezca alguna (D12), pero si va es una de ellas:
 * una archivada o de otro club no está entre las que se ofrecen. */
function checkPosition(
  positionId: string,
  positionChoices: readonly NamedPosition[],
): NewMemberIssueCode | null {
  return checkOptional(
    positionId,
    (id) => positionChoices.find((position) => position.id === id) ?? null,
    "position_unknown",
  );
}

/** Todos los campos que no valen, no el primero: el formulario los marca de
 * una vez, y lo usa también para avisar antes de enviar. No lee nada: las
 * posiciones las trae quien llama. */
export function listNewMemberIssues(
  submission: NewMemberSubmission,
  { todayInClub, positionChoices }: NewMemberContext,
): readonly NewMemberIssue[] {
  const auf = { number: submission.aufNumber, expiry: submission.aufExpiry };
  const checks: readonly FieldCheck[] = [
    ["fullName", isBlank(submission.fullName) ? "full_name_missing" : null],
    ["email", looksLikeEmail(submission.email) ? null : "email_malformed"],
    [
      "country",
      checkOptional(submission.country, parseCountry, "country_unknown"),
    ],
    ["positionId", checkPosition(submission.positionId, positionChoices)],
    [
      "experienceLevel",
      checkOptional(
        submission.experienceLevel,
        parseExperienceLevel,
        "experience_level_unknown",
      ),
    ],
    ["gender", checkOptional(submission.gender, parseGender, "gender_unknown")],
    ["aufNumber", checkAufNumber(auf)],
    ["aufExpiry", checkAufExpiry(auf, todayInClub)],
  ];
  return checks.flatMap(([field, code]) =>
    code === null ? [] : [{ field, code }],
  );
}

/** Los valores salen de los mismos `parse` que las comprobaciones: sin
 * avisos, un dato escrito nunca se convierte en `null`. */
function validateNewMember(
  submission: NewMemberSubmission,
  context: NewMemberContext,
): ValidNewMember {
  const issues = listNewMemberIssues(submission, context);
  if (issues.length > 0) {
    throw new NewMemberValidationError(issues);
  }
  return {
    full_name: submission.fullName.trim(),
    email: submission.email.trim().toLowerCase(),
    country: optionalValueOf(submission.country, parseCountry),
    position_id: optionalValueOf(submission.positionId, (id) => id),
    experience_level: optionalValueOf(
      submission.experienceLevel,
      parseExperienceLevel,
    ),
    gender: optionalValueOf(submission.gender, parseGender),
    auf_number: optionalValueOf(submission.aufNumber, (number) =>
      number.trim(),
    ),
    auf_expiry: optionalValueOf(submission.aufExpiry, (expiry) => expiry),
  };
}

async function findAdministrator(
  gateways: Pick<MemberInvitationGateways, "members">,
  callerId: string,
): Promise<RoleRequestMember> {
  const caller = await gateways.members.findRoleRequestMember(callerId);
  if (caller === null) {
    throw new MemberNotFoundError(callerId);
  }
  if (!hasCapability(caller.role, "manageUsersAndRoles")) {
    throw new MemberInvitationForbiddenError();
  }
  return caller;
}

/** La identidad y la fila son dos escrituras en dos sistemas, sin transacción
 * que las cubra: si la fila falla, se deshace la identidad para que el correo
 * no quede tomado por una cuenta sin miembro. Como en el registro, un borrado
 * que también falla se dice en vez de esconderse. */
async function insertMemberOrUndoIdentity(
  gateways: MemberInvitationGateways,
  row: InvitedMemberRow,
): Promise<void> {
  try {
    await gateways.invitees.insertInvitedMember(row);
  } catch (insertError) {
    try {
      await gateways.identities.deleteIdentity(row.user_id);
    } catch (deleteError) {
      throw new Error(
        `No se pudo crear la fila del miembro y la identidad ${row.user_id} queda huérfana: ${String(deleteError)}`,
        { cause: insertError },
      );
    }
    throw insertError;
  }
}

async function assignGroups(
  gateways: MemberInvitationGateways,
  request: { readonly callerId: string; readonly userId: string },
  groupIds: ReadonlySet<string>,
): Promise<void> {
  for (const groupId of groupIds) {
    await assignGroupMember(gateways, { ...request, groupId });
  }
}

type InvitationRequest = {
  readonly clubId: string;
  readonly email: string;
  readonly now: Date;
  readonly appUrl: string;
};

async function sendInvitation(
  gateways: MemberInvitationGateways,
  request: InvitationRequest,
): Promise<InvitationDelivery> {
  const availability = await gateways
    .emailDeliveryForClub(request.clubId)
    .checkAvailability(request.now);
  if (availability.kind === "unavailable") {
    return { kind: "not_sent", reason: availability.reason };
  }
  const outcome = await gateways.invitationEmail.requestConfirmationEmail(
    request.email,
    request.appUrl,
  );
  return describeOutcome(outcome);
}

/** Cuando esto corre el miembro ya existe, así que ningún fallo puede subir
 * como error: la respuesta sería un 500, y reintentar daría un 409 con el
 * miembro creado y sin invitación. Se registra como invitación no enviada, con
 * su causa, y la pantalla ofrece reenviarla. */
async function sendInvitationAfterCreation(
  gateways: MemberInvitationGateways,
  request: InvitationRequest,
): Promise<InvitationDelivery> {
  try {
    return await sendInvitation(gateways, request);
  } catch (error) {
    return {
      kind: "not_sent",
      reason: describeErrorWithoutEmail(error, request.email),
    };
  }
}

/** La invitación de un alta que no se hizo (#31): dice lo mismo que diría la
 * de verdad hasta donde se sabe sin mandarla, para que un club sin envíos no
 * distinga los dos casos. Gasta un envío del cupo aunque no salga ningún
 * correo: un cupo que no bajara delataría la cuenta. Repite la comprobación de
 * `sendInvitation` y la captura de `sendInvitationAfterCreation`: si cambian,
 * esto cambia con ellas o el alta vuelve a delatarla. */
async function describeInvitationNotSent(
  gateways: MemberInvitationGateways,
  request: InvitationRequest,
): Promise<InvitationDelivery> {
  try {
    const availability = await gateways
      .emailDeliveryForClub(request.clubId)
      .checkAvailability(request.now);
    return availability.kind === "unavailable"
      ? { kind: "not_sent", reason: availability.reason }
      : { kind: "sent" };
  } catch (error) {
    return {
      kind: "not_sent",
      reason: describeErrorWithoutEmail(error, request.email),
    };
  }
}

/** El correo ya tiene cuenta. Si es de un socio del club, el Admin lo sabe y
 * se le dice quién es. Si no, la respuesta es la de un alta nueva, con un id
 * recién inventado que no es el de nadie, y sólo se escribe el envío gastado
 * del cupo del club (#31). */
async function rejectClubMemberOrAnswerAsNew(
  gateways: MemberInvitationGateways,
  member: ValidNewMember,
  invitation: InvitationRequest,
): Promise<CreatedMember> {
  const existingMember = await gateways.invitees.findClubMemberByEmail({
    clubId: invitation.clubId,
    email: member.email,
  });
  if (existingMember !== null) {
    throw new MemberEmailTakenError(existingMember);
  }
  return {
    member: {
      userId: randomUUID(),
      fullName: member.full_name,
      email: member.email,
    },
    invitation: await describeInvitationNotSent(gateways, invitation),
  };
}

function describeOutcome(
  outcome: Awaited<
    ReturnType<ConfirmationEmailGateway["requestConfirmationEmail"]>
  >,
): InvitationDelivery {
  switch (outcome.kind) {
    case "requested":
      return { kind: "sent" };
    case "not_requested":
      return {
        kind: "not_sent",
        reason: "La identidad del miembro ya no existe.",
      };
    case "failed":
    case "rate_limited":
      return { kind: "not_sent", reason: outcome.reason };
  }
}

export type NewMemberRequest = {
  readonly callerId: string;
  readonly submission: NewMemberSubmission;
  /** El día del club (NFR-003): el de ingreso, contra el que se mide el
   * vencimiento del AUF. */
  readonly todayInClub: string;
  readonly now: Date;
  /** El idioma con el que trabaja el Admin. */
  readonly locale: Locale;
  /** La dirección de la petición: el enlace vuelve a este despliegue. */
  readonly appUrl: string;
};

export async function createInvitedMember(
  gateways: MemberInvitationGateways,
  request: NewMemberRequest,
): Promise<CreatedMember> {
  // Primero quién llama: las posiciones que valen son las de su club.
  const caller = await findAdministrator(gateways, request.callerId);
  const { positionId } = request.submission;
  const positions = await gateways.positions.findClubPositions(
    caller.clubId,
    isBlank(positionId) ? [] : [positionId],
  );
  const member = validateNewMember(request.submission, {
    todayInClub: request.todayInClub,
    positionChoices: offeredPositions(positions, null),
  });
  const groupIds = new Set(request.submission.groupIds);
  // Antes de crear la identidad: un grupo que no es del club no deja nada a
  // medias.
  await assertClubGroups(gateways, caller.clubId, groupIds);

  const invitation: InvitationRequest = {
    clubId: caller.clubId,
    email: member.email,
    now: request.now,
    appUrl: request.appUrl,
  };
  const identity = await gateways.identities.createInvitedIdentity(
    member.email,
  );
  if (identity.kind === "already_registered") {
    return rejectClubMemberOrAnswerAsNew(gateways, member, invitation);
  }
  await insertMemberOrUndoIdentity(gateways, {
    ...member,
    club_id: caller.clubId,
    user_id: identity.userId,
    role: "Player",
    account_status: "incomplete",
    email_locale: request.locale,
  });
  await assignGroups(
    gateways,
    { callerId: request.callerId, userId: identity.userId },
    groupIds,
  );

  return {
    member: {
      userId: identity.userId,
      fullName: member.full_name,
      email: member.email,
    },
    invitation: await sendInvitationAfterCreation(gateways, invitation),
  };
}

/** Todavía no entró quien sigue a medias y no canjeó ningún enlace: canjear
 * el de la invitación confirma el correo. Una cuenta activa o de baja ya no
 * tiene invitación pendiente. */
async function findPendingInvitee(
  gateways: MemberInvitationGateways,
  scope: MemberScope,
): Promise<Invitee> {
  const invitee = await gateways.invitees.findInvitee(scope);
  if (invitee === null) {
    throw new MemberRecordNotFoundError();
  }
  if (
    invitee.accountStatus !== "incomplete" ||
    (await gateways.identities.isEmailConfirmed(scope.userId))
  ) {
    throw new InvitationNotPendingError();
  }
  return invitee;
}

export type InvitationResendRequest = {
  readonly callerId: string;
  readonly userId: string;
  readonly now: Date;
  readonly appUrl: string;
};

/** Reenvía la invitación con un enlace nuevo, que invalida el anterior. El
 * límite es el del reenvío de la confirmación, con su mismo registro. */
export async function resendInvitation(
  gateways: MemberInvitationGateways,
  request: InvitationResendRequest,
): Promise<void> {
  const caller = await findAdministrator(gateways, request.callerId);
  const invitee = await findPendingInvitee(gateways, {
    clubId: caller.clubId,
    userId: request.userId,
  });
  const resend = await resendConfirmationEmail(
    {
      requests: gateways.invitationRequestsForClub(caller.clubId),
      confirmationEmail: gateways.invitationEmail,
      emailDelivery: gateways.emailDeliveryForClub(caller.clubId),
    },
    { email: invitee.email, now: request.now, appUrl: request.appUrl },
  );
  if (resend.kind === "rate_limited") {
    throw new InvitationRateLimitedError(resend.retryAfterMinutes);
  }
  if (resend.kind === "email_unavailable") {
    throw new InvitationNotSentError(resend.reason);
  }
  const delivery = describeOutcome(await resend.deliver());
  if (delivery.kind === "not_sent") {
    throw new InvitationNotSentError(delivery.reason);
  }
}
