import { randomUUID } from "node:crypto";

/**
 * Qué se siembra en cada club de prueba (#9): filas en todas las tablas con
 * `club_id` y archivos en cada bucket.
 *
 * Es puro: no habla con la base. `size` es cuántas veces se repite cada cosa,
 * y es lo que hace que A y B tengan cantidades distintas. Todo texto que
 * alguien llega a leer lleva el marcador del club.
 */

export const CLUB_MEMBERS = [
  { key: "admin", role: "Admin", isActive: true },
  { key: "coach", role: "Coach", isActive: true },
  { key: "committee", role: "Committee", isActive: true },
  { key: "player", role: "Player", isActive: true },
  { key: "inactive", role: "Player", isActive: false },
] as const;

type ClubMember = (typeof CLUB_MEMBERS)[number];
export type ClubMemberKey = ClubMember["key"];
export type ClubMemberRole = ClubMember["role"];

type SeedMember = { readonly userId: string; readonly email: string };

export type ClubSeed = {
  readonly clubId: string;
  readonly slug: string;
  readonly marker: string;
  readonly size: number;
  readonly members: Readonly<Record<ClubMemberKey, SeedMember>>;
  readonly now: Date;
};

/** El orden de siembra: una tabla va después de aquellas a las que apunta.
 * La limpieza lo recorre al revés. */
export const SEED_ORDER = [
  "club_positions",
  "club_position_names",
  "club_session_pack_options",
  "club_sign_in_texts",
  "club_social_links",
  "evaluation_categories",
  "members",
  "memberships",
  "role_requests",
  "groups",
  "group_memberships",
  "event_cover_uploads",
  "event_series",
  "event_series_groups",
  "events",
  "event_groups",
  "event_rsvps",
  "attendance_records",
  "payments",
  "session_ledger",
  "team_splits",
  "team_split_members",
  "member_evaluations",
  "member_evaluation_ratings",
  "news_cover_uploads",
  "news_posts",
  "news_post_groups",
  "news_post_attachments",
  "news_inline_images",
  "notifications",
  "training_cycles",
  "training_cycle_groups",
  "training_cycle_weeks",
  "training_routines",
  "training_marks",
  "training_member_marks",
  "training_exercises",
  "training_routine_items",
  "training_cycle_days",
  "audit_log",
  "confirmation_email_requests",
  "email_send_requests",
  "password_recovery_requests",
  "registration_requests",
  "directory_email_sends",
] as const;

type SeededTable = (typeof SEED_ORDER)[number];
type SeedRow = Readonly<Record<string, unknown>>;
type SeedRows = Readonly<Record<SeededTable, readonly SeedRow[]>>;

const WEBP = "image/webp";
export const PDF = "application/pdf";

export type SeedFile = {
  readonly bucket: string;
  readonly path: string;
  readonly contentType: typeof WEBP | typeof PDF;
};

export type ClubDataset = {
  readonly club: SeedRow;
  readonly rows: SeedRows;
  readonly files: readonly SeedFile[];
};

const DAY_MS = 24 * 60 * 60 * 1000;
const DAYS_PER_WEEK = 7;
/** Antes del entrenamiento pasado: la asistencia sólo cuenta las sesiones
 * desde que el socio ingresó. */
const JOINED_DAYS_AGO = 30;
/** Detrás de las posiciones, categorías y packs que siembra el alta del club
 * (`clubs_seed_default_*`), para no chocar con su orden. */
const AFTER_DEFAULTS = 100;
/** Los packs de serie son de 5 y de 10 sesiones. */
const FIRST_EXTRA_PACK_SESSIONS = 20;
/** Los cupos de correo se cuentan entre todos los clubes en ventanas de un
 * día: estas filas son viejas para no gastar el cupo de nadie. */
const QUOTA_ROW_AGE_DAYS = 3;
const ATTACHMENT_SIZE_BYTES = 512;
const FEE_CENTS = 4_500;
const PACK_SESSIONS = 5;

function dateInDays(now: Date, days: number): string {
  return new Date(now.getTime() + days * DAY_MS).toISOString().slice(0, 10);
}

/** El lunes de la semana de `now`: un ciclo no puede empezar otro día. */
function mondayOf(now: Date): string {
  const daysSinceMonday = (now.getUTCDay() + DAYS_PER_WEEK - 1) % DAYS_PER_WEEK;
  return dateInDays(now, -daysSinceMonday);
}

/** A quién se dirige la fila `index`: la primera, a los grupos del club; las
 * demás, a todo el club. Así B tiene de las dos clases, y una política que se
 * olvide del club en cualquiera de sus dos ramas deja ver algo. */
function audienceOf<Wide extends string>(
  index: number,
  wide: Wide,
): "groups" | Wide {
  return index === 0 ? "groups" : wide;
}

function newIds(count: number): readonly string[] {
  return Array.from({ length: count }, () => randomUUID());
}

type SeedPart<Table extends SeededTable> = {
  readonly rows: Pick<SeedRows, Table>;
  readonly files: readonly SeedFile[];
};

/** Lo que comparten las filas de un club. */
type SeedContext = ClubSeed & {
  readonly groupIds: readonly string[];
  /** Un texto visible: lo numera y le pone el marcador del club. */
  readonly label: (text: string, index: number) => string;
};

function seedConfiguration(
  context: SeedContext,
): SeedPart<
  | "club_positions"
  | "club_position_names"
  | "club_session_pack_options"
  | "club_sign_in_texts"
  | "club_social_links"
> {
  const { clubId, size, marker, label } = context;
  const positionIds = newIds(size);
  return {
    files: [],
    rows: {
      club_positions: positionIds.map((id, index) => ({
        id,
        club_id: clubId,
        sort_order: AFTER_DEFAULTS + index,
      })),
      club_position_names: positionIds.flatMap((id, index) =>
        ["en", "es"].map((locale) => ({
          position_id: id,
          club_id: clubId,
          locale,
          name: label("Posición", index),
        })),
      ),
      club_session_pack_options: positionIds.map((_, index) => ({
        club_id: clubId,
        sessions: FIRST_EXTRA_PACK_SESSIONS + index,
        position: AFTER_DEFAULTS + index,
      })),
      club_sign_in_texts: ["en", "es"].slice(0, size).map((locale) => ({
        club_id: clubId,
        locale,
        welcome: `Bienvenida ${marker}`,
        tagline: `Lema ${marker}`,
      })),
      club_social_links: ["instagram", "website"]
        .slice(0, size)
        .map((network) => ({
          club_id: clubId,
          network,
          url: `https://example.test/${marker}`,
        })),
    },
  };
}

function seedPeople(
  context: SeedContext,
): SeedPart<
  "members" | "memberships" | "role_requests" | "groups" | "group_memberships"
> {
  const { clubId, size, marker, members, groupIds, now, label } = context;
  const photoPath = `${members.player.userId}/${randomUUID()}.webp`;
  // Sin membresía al día la frontera trata al socio como quien no pagó, así
  // que los activos la tienen siempre; el inactivo, sólo en el club grande.
  const paying = CLUB_MEMBERS.filter(({ isActive }) => isActive || size > 1);
  const requesters = [members.player, members.committee].slice(0, size);
  return {
    files: [{ bucket: "member-photos", path: photoPath, contentType: WEBP }],
    rows: {
      members: CLUB_MEMBERS.map(({ key, role, isActive }) => ({
        club_id: clubId,
        user_id: members[key].userId,
        full_name: `Socio ${key} ${marker}`,
        email: members[key].email,
        role,
        account_status: isActive ? "active" : "inactive",
        country: "AU",
        date_of_birth: "1994-03-02",
        joined_on: dateInDays(now, -JOINED_DAYS_AGO),
        membership_type: "Full",
        photo_path: key === "player" ? photoPath : null,
      })),
      memberships: paying.map(({ key }) => ({
        club_id: clubId,
        user_id: members[key].userId,
        plan: "Full",
        status: "active",
      })),
      role_requests: requesters.map((member) => ({
        club_id: clubId,
        user_id: member.userId,
        requested_role: "Coach",
        justification: `Quiero entrenar ${marker}`,
      })),
      groups: groupIds.map((id, index) => ({
        id,
        club_id: clubId,
        name: label("Grupo", index),
      })),
      group_memberships: groupIds.map((groupId) => ({
        club_id: clubId,
        group_id: groupId,
        user_id: members.player.userId,
      })),
    },
  };
}

type EventIds = {
  readonly covers: readonly string[];
  readonly series: readonly string[];
  readonly past: readonly string[];
  readonly upcoming: readonly string[];
};

function newEventIds(size: number): EventIds {
  return {
    covers: newIds(size),
    series: newIds(size),
    past: newIds(size),
    upcoming: newIds(size),
  };
}

/** El calendario: por cada serie, un evento pasado y uno que viene, éste con
 * portada. Los grupos son del primer evento pasado y del primero que viene,
 * que son los dirigidos a grupos. */
function seedCalendar(
  context: SeedContext,
  ids: EventIds,
): SeedPart<
  | "event_cover_uploads"
  | "event_series"
  | "event_series_groups"
  | "events"
  | "event_groups"
> {
  const { clubId, members, groupIds, now, label } = context;
  const lastWeek = dateInDays(now, -DAYS_PER_WEEK);
  const nextWeek = dateInDays(now, DAYS_PER_WEEK);
  const event = (title: string, index: number): SeedRow => ({
    club_id: clubId,
    author_id: members.coach.userId,
    event_type: "training",
    title: label(title, index),
    location: label("Piscina", index),
    // El buscador de lugares sólo enseña los elegidos, no el texto libre.
    place_name: label("Piscina", index),
    notes: label("Notas", index),
    start_time: "19:00",
    audience: audienceOf(index, "all"),
  });
  return {
    files: ids.covers.flatMap((id) =>
      ["thumb", "large"].map((variant) => ({
        bucket: "event-covers",
        path: `${clubId}/${id}-${variant}.webp`,
        contentType: WEBP,
      })),
    ),
    rows: {
      // De quien organiza: la de un Coach no valdría ni en su propio club.
      event_cover_uploads: ids.covers.map((id) => ({
        id,
        club_id: clubId,
        uploaded_by: members.admin.userId,
      })),
      event_series: ids.series.map((id, index) => ({
        ...event("Serie", index),
        id,
        starts_on: lastWeek,
        ends_on: nextWeek,
        weekdays: [1],
      })),
      event_series_groups: groupIds.map((groupId) => ({
        club_id: clubId,
        series_id: ids.series[0],
        group_id: groupId,
      })),
      events: [
        ...ids.past.map((id, index) => ({
          ...event("Entrenamiento pasado", index),
          id,
          starts_on: lastWeek,
          series_id: ids.series[index],
          cover_upload_id: null,
        })),
        ...ids.upcoming.map((id, index) => ({
          ...event("Entrenamiento que viene", index),
          id,
          starts_on: nextWeek,
          series_id: null,
          cover_upload_id: ids.covers[index],
        })),
      ],
      event_groups: [ids.past[0], ids.upcoming[0]].flatMap((eventId) =>
        groupIds.map((groupId) => ({
          club_id: clubId,
          event_id: eventId,
          group_id: groupId,
        })),
      ),
    },
  };
}

/** Quién va y quién fue: respuestas al evento que viene, y asistencia y
 * equipos del pasado. */
function seedParticipation(
  context: SeedContext,
  ids: EventIds,
): SeedPart<
  "event_rsvps" | "attendance_records" | "team_splits" | "team_split_members"
> {
  const { clubId, size, members, now, label } = context;
  const splitIds = newIds(size);
  return {
    files: [],
    rows: {
      event_rsvps: ids.upcoming.map((eventId) => ({
        club_id: clubId,
        event_id: eventId,
        user_id: members.player.userId,
        response: "yes",
      })),
      attendance_records: ids.past.map((eventId) => ({
        club_id: clubId,
        event_id: eventId,
        user_id: members.player.userId,
        status: "present",
        recorded_by: members.coach.userId,
      })),
      team_splits: splitIds.map((id, index) => ({
        id,
        club_id: clubId,
        event_id: ids.past[index],
        mode: "manual",
        team_a_name: label("Azul", index),
        team_a_color: "#1C6EA4",
        team_b_name: label("Oro", index),
        team_b_color: "#C99A3E",
        created_by: members.coach.userId,
        // Sin publicar no los ve nadie, y no habría fuga que encontrar.
        published_at: now.toISOString(),
        published_by: members.coach.userId,
      })),
      team_split_members: splitIds.map((splitId) => ({
        club_id: clubId,
        split_id: splitId,
        user_id: members.player.userId,
        team: "a",
      })),
    },
  };
}

function seedPayments(
  context: SeedContext,
): SeedPart<"payments" | "session_ledger"> {
  const { clubId, size, members, label } = context;
  const paymentIds = newIds(size);
  return {
    files: [],
    rows: {
      payments: paymentIds.map((id, index) => ({
        id,
        club_id: clubId,
        user_id: members.player.userId,
        stripe_charge_id: `ch_isolation_${id}`,
        amount_cents: FEE_CENTS,
        status: "paid",
        description: label("Pack de sesiones", index),
      })),
      session_ledger: paymentIds.map((id) => ({
        club_id: clubId,
        user_id: members.player.userId,
        kind: "pack_purchase",
        delta: PACK_SESSIONS,
        pack_payment_id: id,
      })),
    },
  };
}

function seedEvaluations(
  context: SeedContext,
): SeedPart<
  "evaluation_categories" | "member_evaluations" | "member_evaluation_ratings"
> {
  const { clubId, size, members, label } = context;
  const categoryIds = newIds(size);
  const evaluations = [members.player, members.committee]
    .slice(0, size)
    .map(({ userId }) => ({ id: randomUUID(), userId }));
  return {
    files: [],
    rows: {
      evaluation_categories: categoryIds.map((id, index) => ({
        id,
        club_id: clubId,
        name: label("Categoría", index),
        sort_order: AFTER_DEFAULTS + index,
      })),
      member_evaluations: evaluations.map(({ id, userId }) => ({
        id,
        club_id: clubId,
        user_id: userId,
        updated_by: members.coach.userId,
      })),
      member_evaluation_ratings: evaluations.map(({ id }, index) => ({
        club_id: clubId,
        evaluation_id: id,
        category_id: categoryIds[index],
        rating: 7,
      })),
    },
  };
}

type NewsPlan = {
  readonly coverIds: readonly string[];
  readonly imageIds: readonly string[];
  readonly posts: readonly { readonly id: string; readonly pdfPath: string }[];
};

function planNews({ clubId, size }: SeedContext): NewsPlan {
  return {
    coverIds: newIds(size),
    imageIds: newIds(size),
    posts: newIds(size).map((id) => ({
      id,
      pdfPath: `${clubId}/${id}/${randomUUID()}.pdf`,
    })),
  };
}

function newsFiles(clubId: string, plan: NewsPlan): readonly SeedFile[] {
  const imagePaths = [
    ...plan.coverIds.flatMap((id) => [
      `${clubId}/covers/${id}-thumb.webp`,
      `${clubId}/covers/${id}-large.webp`,
    ]),
    ...plan.imageIds.map((id) => `${clubId}/inline-images/${id}.webp`),
  ];
  const bucket = "news-attachments";
  return [
    ...imagePaths.map((path) => ({ bucket, path, contentType: WEBP }) as const),
    ...plan.posts.map(
      ({ pdfPath }) => ({ bucket, path: pdfPath, contentType: PDF }) as const,
    ),
  ];
}

function seedNews(
  context: SeedContext,
): SeedPart<
  | "news_cover_uploads"
  | "news_posts"
  | "news_post_groups"
  | "news_post_attachments"
  | "news_inline_images"
  | "notifications"
> {
  const { clubId, marker, members, groupIds, label } = context;
  const plan = planNews(context);
  const uploaded = { club_id: clubId, uploaded_by: members.coach.userId };
  return {
    files: newsFiles(clubId, plan),
    rows: {
      news_cover_uploads: plan.coverIds.map((id) => ({ ...uploaded, id })),
      news_posts: plan.posts.map(({ id }, index) => ({
        id,
        club_id: clubId,
        author_id: members.coach.userId,
        title: label("Noticia", index),
        body: label("Cuerpo", index),
        category: "news",
        audience: audienceOf(index, "club"),
        cover_upload_id: plan.coverIds[index],
      })),
      news_post_groups: groupIds.map((groupId) => ({
        club_id: clubId,
        post_id: plan.posts[0]?.id,
        group_id: groupId,
      })),
      news_post_attachments: plan.posts.map(({ id, pdfPath }) => ({
        club_id: clubId,
        post_id: id,
        storage_path: pdfPath,
        file_name: `Documento ${marker}.pdf`,
        content_type: PDF,
        size_bytes: ATTACHMENT_SIZE_BYTES,
      })),
      news_inline_images: plan.imageIds.map((id, index) => ({
        ...uploaded,
        id,
        post_id: plan.posts[index]?.id,
      })),
      notifications: plan.posts.map(({ id }, index) => ({
        club_id: clubId,
        user_id: members.player.userId,
        type: "news_post_published",
        data: { postId: id, title: label("Noticia", index) },
      })),
    },
  };
}

function seedCycles(
  context: SeedContext,
  cycleIds: readonly string[],
): SeedPart<
  "training_cycles" | "training_cycle_groups" | "training_cycle_weeks"
> {
  const { clubId, members, groupIds, now, label } = context;
  return {
    files: [],
    rows: {
      training_cycles: cycleIds.map((id, index) => ({
        id,
        club_id: clubId,
        name: label("Ciclo", index),
        event_name: label("Torneo", index),
        start_date: mondayOf(now),
        weeks: 4,
        status: "active",
        audience: audienceOf(index, "club"),
        created_by: members.coach.userId,
      })),
      training_cycle_groups: groupIds.map((groupId) => ({
        club_id: clubId,
        cycle_id: cycleIds[0],
        group_id: groupId,
      })),
      training_cycle_weeks: cycleIds.map((cycleId, index) => ({
        club_id: clubId,
        cycle_id: cycleId,
        week_no: 1,
        note: label("Semana", index),
      })),
    },
  };
}

function seedWorkouts(
  context: SeedContext,
  cycleIds: readonly string[],
): SeedPart<
  | "training_routines"
  | "training_marks"
  | "training_member_marks"
  | "training_exercises"
  | "training_routine_items"
  | "training_cycle_days"
> {
  const { clubId, size, members, label } = context;
  const routineIds = newIds(size);
  const markIds = newIds(size);
  const exercises = newIds(size).map((id) => ({
    id,
    imagePath: `club/${clubId}/${id}/0.webp`,
  }));
  return {
    files: exercises.map(({ imagePath }) => ({
      bucket: "training-exercise-images",
      path: imagePath,
      contentType: WEBP,
    })),
    rows: {
      training_routines: routineIds.map((id, index) => ({
        id,
        club_id: clubId,
        cycle_id: cycleIds[index],
        name: label("Rutina", index),
        color_index: index,
      })),
      training_marks: markIds.map((id, index) => ({
        id,
        club_id: clubId,
        name: label("Marca", index),
      })),
      training_member_marks: markIds.map((markId) => ({
        club_id: clubId,
        mark_id: markId,
        user_id: members.player.userId,
        value: 80,
      })),
      training_exercises: exercises.map(({ id, imagePath }, index) => ({
        id,
        club_id: clubId,
        source: "club",
        name: label("Ejercicio", index),
        image_start_path: imagePath,
      })),
      training_routine_items: routineIds.map((routineId, index) => ({
        club_id: clubId,
        routine_id: routineId,
        position: 1,
        kind: "exercise",
        exercise_id: exercises[index]?.id,
        note: label("Nota", index),
      })),
      training_cycle_days: routineIds.map((routineId, index) => ({
        club_id: clubId,
        cycle_id: cycleIds[index],
        routine_id: routineId,
        week_no: 1,
        weekday: 1,
        slot: 1,
      })),
    },
  };
}

/** Lo que la app apunta sin que nadie lo lea: la bitácora y los cupos. */
function seedRecords(
  context: SeedContext,
): SeedPart<
  | "audit_log"
  | "confirmation_email_requests"
  | "email_send_requests"
  | "password_recovery_requests"
  | "registration_requests"
  | "directory_email_sends"
> {
  const { clubId, size, members, now } = context;
  const ids = newIds(size);
  const requestedAt = new Date(
    now.getTime() - QUOTA_ROW_AGE_DAYS * DAY_MS,
  ).toISOString();
  const quotaRow = { club_id: clubId, requested_at: requestedAt };
  return {
    files: [],
    rows: {
      audit_log: ids.map(() => ({
        club_id: clubId,
        actor_id: members.admin.userId,
        action: "member.role_changed",
        entity_type: "member",
        entity_id: members.player.userId,
        result: "success",
      })),
      confirmation_email_requests: ids.map((id) => ({
        ...quotaRow,
        email_hash: id,
      })),
      email_send_requests: ids.map(() => quotaRow),
      password_recovery_requests: ids.map((id) => ({
        ...quotaRow,
        email_hash: id,
      })),
      registration_requests: ids.map((id) => ({
        ...quotaRow,
        subject_kind: "email",
        subject_hash: id,
      })),
      directory_email_sends: ids.map((id) => ({
        club_id: clubId,
        sender_id: members.admin.userId,
        request_id: id,
        reserved_count: 1,
        sent_count: 0,
        created_at: requestedAt,
      })),
    },
  };
}

export function clubNameOf(marker: string): string {
  return `Club ${marker}`;
}

export function buildClubDataset(seed: ClubSeed): ClubDataset {
  const { clubId, slug, marker, size } = seed;
  const context: SeedContext = {
    ...seed,
    groupIds: newIds(size),
    label: (text, index) => `${text} ${index + 1} ${marker}`,
  };
  const eventIds = newEventIds(size);
  const cycleIds = newIds(size);
  const people = seedPeople(context);
  const calendar = seedCalendar(context, eventIds);
  const news = seedNews(context);
  const workouts = seedWorkouts(context, cycleIds);
  const logoPath = `${clubId}/${randomUUID()}.webp`;
  return {
    club: {
      id: clubId,
      slug,
      name: clubNameOf(marker),
      registration_name: marker,
      team_a_name: `Azul ${marker}`,
      team_b_name: `Oro ${marker}`,
      logo_path: logoPath,
    },
    rows: {
      ...seedConfiguration(context).rows,
      ...people.rows,
      ...calendar.rows,
      ...seedParticipation(context, eventIds).rows,
      ...seedPayments(context).rows,
      ...seedEvaluations(context).rows,
      ...news.rows,
      ...seedCycles(context, cycleIds).rows,
      ...workouts.rows,
      ...seedRecords(context).rows,
    },
    files: [
      { bucket: "club-logos", path: logoPath, contentType: WEBP },
      ...people.files,
      ...calendar.files,
      ...news.files,
      ...workouts.files,
    ],
  };
}
