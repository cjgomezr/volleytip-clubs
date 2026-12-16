// @vitest-environment node
import sharp from "sharp";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { createServiceRoleClient } from "@/lib/supabase/service-client";
import { addClubDays, clubCalendarDate } from "@/lib/time/club-calendar";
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
  findSeededId,
} from "../support/cross-club-attack";
import {
  expectNothingWritten,
  findTraining,
  type ForeignIdAttack,
  itAnswersAsUnknown,
  itListsNothingForeign,
  rememberSeededRows,
} from "../support/cross-club-cases";
import { readRowsAsService } from "../support/direct-session";
import { listClubFiles } from "../support/two-clubs";
import { describeWithTwoClubs } from "../support/two-clubs-context";

/** Crear y gestionar eventos y series, atacado por la API desde cada rol de A
 * contra lo de B (#13). */

const EVENTS = "/api/v1/events";
const MANAGE = `${EVENTS}/manage`;
const SERIES = `${MANAGE}/series`;
const PLACES = `${MANAGE}/places`;
const UPLOADS = `${MANAGE}/uploads`;
const TEAMS = "/api/v1/teams";
const COVERS_BUCKET = "event-covers";
/** Coach y Player reciben 403 en la frontera. */
const ORGANIZERS: readonly AttackerKey[] = ["admin", "committee"];

const TODAY = clubCalendarDate(new Date());
const EVENT_FIELDS = {
  title: "Evento nuevo",
  eventType: "training",
  startTime: "19:00",
  endTime: "21:00",
  location: "Piscina nueva",
  notes: null,
  audience: { kind: "club" },
};
const SINGLE_EVENT = {
  ...EVENT_FIELDS,
  repeat: "none",
  startsOn: addClubDays(TODAY, 7),
};
const WEEKLY_SERIES = {
  ...EVENT_FIELDS,
  repeat: "weekly",
  weekdays: [1],
  startsOn: addClubDays(TODAY, 1),
  endsOn: addClubDays(TODAY, 14),
};

async function createImage(): Promise<Uint8Array<ArrayBuffer>> {
  const image = sharp({
    create: { width: 8, height: 8, channels: 3, background: "#1c6ea4" },
  });
  return new Uint8Array(await image.png().toBuffer());
}

describeWithTwoClubs("events/manage", ({ clubs, appUrl, rowCounts }) => {
  const service = createServiceRoleClient(process.env);
  const run = { service, clubs, appUrl };
  const { a, b } = clubs;
  const askAs = (key: AttackerKey, request: ApiRequest) =>
    ask(clientOf(appUrl, a, key), request);
  let ownEventId: string;
  let ownSeriesId: string;
  let ownGroupId: string;
  let ownCoverId: string;
  let foreignEventId: string;
  let foreignSeriesId: string;
  let foreignSessionId: string;
  let foreignGroupId: string;
  let foreignCoverId: string;
  let sweepOwnRows: () => Promise<void>;

  beforeAll(async () => {
    ownEventId = await findTraining(service, a, {
      when: "upcoming",
      audience: "groups",
    });
    ownSeriesId = await findSeededId(service, "event_series", a);
    ownGroupId = await findSeededId(service, "groups", a);
    ownCoverId = await findSeededId(service, "event_cover_uploads", a);
    foreignEventId = await findTraining(service, b, {
      when: "upcoming",
      audience: "all",
    });
    foreignSeriesId = await findSeededId(service, "event_series", b);
    foreignSessionId = await findTraining(service, b, {
      when: "past",
      audience: "all",
    });
    foreignGroupId = await findSeededId(service, "groups", b);
    foreignCoverId = await findSeededId(service, "event_cover_uploads", b);
    sweepOwnRows = await rememberSeededRows(service, a);
  });

  afterEach(() => sweepOwnRows());

  describe("listados", () => {
    itListsNothingForeign(run, [
      {
        name: "events/manage/places",
        pathOf: () => PLACES,
        reachableBy: ORGANIZERS,
      },
    ]);

    it("GET events/manage/places trae el lugar de A y ninguno más", async () => {
      const answer = await askAs("admin", { method: "GET", path: PLACES });

      const { places } = dataOf<{ places: readonly { name: string }[] }>(
        answer,
      );
      expect(places).toHaveLength(rowCounts.a.event_series ?? 0);
      expect(places[0]?.name).toContain(a.marker);
    });
  });

  describe("identificador de otro club", () => {
    const eventRefusal = { status: 404, proof: "El evento no existe." };
    const seriesRefusal = { status: 404, proof: "La serie no existe." };

    itAnswersAsUnknown(run, [
      {
        name: "PATCH events/manage/[id]",
        foreignId: () => foreignEventId,
        requestFor: (id) => ({
          method: "PATCH",
          path: `${MANAGE}/${id}`,
          body: { title: "Evento robado", endTime: "21:00" },
        }),
        reachableBy: ORGANIZERS,
        refusal: eventRefusal,
      },
      {
        name: "POST events/manage/[id]/cancellation",
        foreignId: () => foreignEventId,
        requestFor: (id) => ({
          method: "POST",
          path: `${MANAGE}/${id}/cancellation`,
        }),
        reachableBy: ORGANIZERS,
        refusal: eventRefusal,
      },
      {
        name: "PATCH events/manage/series/[id]",
        foreignId: () => foreignSeriesId,
        requestFor: (id) => ({
          method: "PATCH",
          path: `${SERIES}/${id}`,
          body: { title: "Serie robada", endTime: "21:00" },
        }),
        reachableBy: ORGANIZERS,
        refusal: seriesRefusal,
      },
      {
        name: "POST events/manage/series/[id]/cancellation",
        foreignId: () => foreignSeriesId,
        requestFor: (id) => ({
          method: "POST",
          path: `${SERIES}/${id}/cancellation`,
        }),
        reachableBy: ORGANIZERS,
        refusal: seriesRefusal,
      },
    ]);
  });

  describe("identificador de otro club en el cuerpo", () => {
    /** Dónde se puede nombrar un grupo o una imagen: al crear y al editar, un
     * evento suelto o una serie. */
    const writes: readonly {
      readonly name: string;
      readonly requestWith: (fields: object) => ApiRequest;
    }[] = [
      {
        name: "POST events/manage de un evento suelto",
        requestWith: (fields) => ({
          method: "POST",
          path: MANAGE,
          body: { ...SINGLE_EVENT, ...fields },
        }),
      },
      {
        name: "POST events/manage de una serie",
        requestWith: (fields) => ({
          method: "POST",
          path: MANAGE,
          body: { ...WEEKLY_SERIES, ...fields },
        }),
      },
      {
        name: "PATCH events/manage/[id] de A",
        requestWith: (fields) => ({
          method: "PATCH",
          path: `${MANAGE}/${ownEventId}`,
          body: { endTime: "21:00", ...fields },
        }),
      },
      {
        name: "PATCH events/manage/series/[id] de A",
        requestWith: (fields) => ({
          method: "PATCH",
          path: `${SERIES}/${ownSeriesId}`,
          body: { endTime: "21:00", ...fields },
        }),
      },
    ];

    itAnswersAsUnknown(
      run,
      writes.flatMap(({ name, requestWith }): readonly ForeignIdAttack[] => [
        {
          // Junto a uno de A: uno propio no puede colar el ajeno.
          name: `${name} con un grupo`,
          foreignId: () => foreignGroupId,
          requestFor: (id) =>
            requestWith({
              audience: { kind: "groups", groupIds: [ownGroupId, id] },
            }),
          reachableBy: ORGANIZERS,
          refusal: { status: 422, proof: "event_audience_foreign_group" },
        },
        {
          name: `${name} con una imagen`,
          foreignId: () => foreignCoverId,
          requestFor: (id) => requestWith({ coverUploadId: id }),
          reachableBy: ORGANIZERS,
          refusal: { status: 422, proof: "event_cover_upload_invalid" },
        },
      ]),
    );

    itAnswersAsUnknown(
      run,
      [{}, { weekdays: [1, 3], endsOn: addClubDays(TODAY, 30) }].map(
        (schedule) => ({
          name: `PATCH events/manage/series/[id] de A desde una sesión${
            "weekdays" in schedule ? " con otros días" : ""
          }`,
          foreignId: () => foreignSessionId,
          requestFor: (id): ApiRequest => ({
            method: "PATCH",
            path: `${SERIES}/${ownSeriesId}`,
            body: {
              title: "Serie partida",
              endTime: "21:00",
              fromOccurrenceId: id,
              ...schedule,
            },
          }),
          reachableBy: ORGANIZERS,
          refusal: { status: 409, proof: "session_not_in_series" },
        }),
      ),
    );
  });

  describe("lo que A hace con lo suyo", () => {
    type Step = readonly [AttackerKey, ApiRequest];

    /** Crea algo en A y da después los pasos, con B vigilado. Afirma que todos
     * valen, que ninguno enseña a B y que cada aviso fue a un socio de A. */
    async function expectOnlyOwnEffects(
      creation: ApiRequest,
      stepsAfter: (created: ApiAnswer) => readonly Step[],
    ): Promise<void> {
      await expectNothingWritten(service, [b], async () => {
        const created = await askAs("admin", creation);
        expect(created.status, created.body).toBe(201);
        expectNoTraceOf(b, created, "crear en A");
        for (const [key, request] of stepsAfter(created)) {
          const step = `${request.method} ${request.path} como ${key}`;
          const answer = await askAs(key, request);
          expect(answer.status, `${step}: ${answer.body}`).toBeLessThan(300);
          expectNoTraceOf(b, answer, step);
        }
      });

      const notices = await readRowsAsService(service, "notifications", {
        column: "club_id",
        value: a.id,
      });
      expect(notices.length).toBeGreaterThan(rowCounts.a.notifications ?? 0);
      const ownUserIds = Object.values(a.members).map(({ userId }) => userId);
      expect(ownUserIds).toEqual(
        expect.arrayContaining(notices.map((notice) => notice.user_id)),
      );
    }

    /** Lo que le pasa a un evento de A hasta cancelarlo. La imagen es de A: si
     * no valiera, rechazar la de B no probaría nada. */
    function singleEventSteps(id: string): readonly Step[] {
      const event = `${EVENTS}/${id}`;
      const managed = `${MANAGE}/${id}`;
      const teams = `${TEAMS}/${id}`;
      const change = { startTime: "18:00", coverUploadId: ownCoverId };
      const video = { url: "https://youtu.be/aislamiento" };
      return [
        ["committee", { method: "PATCH", path: managed, body: change }],
        ["coach", { method: "PUT", path: `${event}/video`, body: video }],
        [
          "player",
          { method: "PUT", path: `${event}/rsvp`, body: { response: "yes" } },
        ],
        ["coach", { method: "POST", path: `${teams}/auto-balance` }],
        ["coach", { method: "POST", path: `${teams}/publication` }],
        ["admin", { method: "POST", path: `${managed}/cancellation` }],
      ];
    }

    it("un evento suelto, de crearlo a cancelarlo, no escribe ni avisa en B", async () => {
      await expectOnlyOwnEffects(
        { method: "POST", path: MANAGE, body: SINGLE_EVENT },
        (created) =>
          singleEventSteps(dataOf<{ event: { id: string } }>(created).event.id),
      );
    });

    it("POST events/manage con el club de B en el cuerpo crea el evento en A", async () => {
      const created = await expectNothingWritten(service, [b], () =>
        askAs("admin", {
          method: "POST",
          path: MANAGE,
          body: { ...SINGLE_EVENT, clubId: b.id, club_id: b.id },
        }),
      );

      const [row] = await readRowsAsService(service, "events", {
        column: "id",
        value: dataOf<{ event: { id: string } }>(created).event.id,
      });
      expect(row).toMatchObject({ club_id: a.id });
    });

    it("una serie, de crearla a partirla y cancelarla, no escribe ni avisa en B", async () => {
      await expectOnlyOwnEffects(
        { method: "POST", path: MANAGE, body: WEEKLY_SERIES },
        (created) => {
          const { series, occurrences } = dataOf<{
            series: { id: string };
            occurrences: readonly { id: string }[];
          }>(created);
          const path = `${SERIES}/${series.id}`;
          const split = {
            fromOccurrenceId: occurrences[1]?.id,
            weekdays: [1, 3],
            endsOn: addClubDays(TODAY, 30),
          };
          return [
            ["admin", { method: "PATCH", path, body: { startTime: "18:00" } }],
            ["admin", { method: "PATCH", path, body: split }],
            ["admin", { method: "POST", path: `${path}/cancellation` }],
          ];
        },
      );
    });

    /** Borra la imagen recién subida y devuelve sus dos archivos. */
    async function removeUploadedCover(id: string): Promise<readonly string[]> {
      const paths = ["large", "thumb"].map(
        (variant) => `${a.id}/${id}-${variant}.webp`,
      );
      const { error } = await service.storage.from(COVERS_BUCKET).remove(paths);
      expect(error).toBeNull();
      return paths.map((path) => `${COVERS_BUCKET}/${path}`);
    }

    it.each(ATTACKERS)(
      "POST events/manage/uploads del $attacker de A no deja nada en B",
      async ({ key, attacker }) => {
        const ownBefore = await listClubFiles(service, a.id);
        const foreignBefore = await listClubFiles(service, b.id);

        const answer = await expectNothingWritten(service, [b], async () =>
          askAs(key, {
            method: "POST",
            path: `${UPLOADS}?clubId=${b.id}`,
            body: await createImage(),
          }),
        );

        const expected = expectedStatus(key, 201, ORGANIZERS);
        expect(answer.status, answer.body).toBe(expected);
        expectNoTraceOf(b, answer, `POST ${UPLOADS} como ${attacker}`);
        const ownAfter = await listClubFiles(service, a.id);
        const uploaded =
          expected === 201
            ? await removeUploadedCover(dataOf<{ id: string }>(answer).id)
            : [];
        expect(await listClubFiles(service, b.id)).toEqual(foreignBefore);
        expect([...ownAfter].sort()).toEqual(
          [...ownBefore, ...uploaded].sort(),
        );
      },
    );
  });
});
