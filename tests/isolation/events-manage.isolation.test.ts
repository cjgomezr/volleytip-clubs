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

describeWithTwoClubs("events/manage", ({ clubs, appUrl, rowCounts }) => {
  const service = createServiceRoleClient(process.env);
  const run = { service, clubs, appUrl };
  const { a, b } = clubs;
  const askAs = (key: AttackerKey, request: ApiRequest) =>
    ask(clientOf(appUrl, a, key), request);
  let ownEventId: string;
  let ownSeriesId: string;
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
          name: `${name} con un grupo`,
          foreignId: () => foreignGroupId,
          requestFor: (id) =>
            requestWith({ audience: { kind: "groups", groupIds: [id] } }),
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
    /** Corre los pasos en orden, con B vigilado, y afirma que todos valen,
     * que ninguno enseña a B y que todo aviso fue a alguien de A. */
    async function expectOnlyOwnNotices(
      steps: () => AsyncGenerator<ApiAnswer>,
    ): Promise<void> {
      const answers = await expectNothingWritten(service, [b], async () => {
        const collected: ApiAnswer[] = [];
        for await (const answer of steps()) {
          expect(answer.status, answer.body).toBeLessThan(300);
          collected.push(answer);
        }
        return collected;
      });
      for (const answer of answers) {
        expectNoTraceOf(b, answer, "una acción de A sobre lo suyo");
      }
      const notices = await readRowsAsService(service, "notifications", {
        column: "club_id",
        value: a.id,
      });
      expect(notices.length).toBeGreaterThan(rowCounts.a.notifications ?? 0);
    }

    it("un evento suelto, de crearlo a cancelarlo, no escribe ni avisa en B aunque el cuerpo nombre su club", async () => {
      await expectOnlyOwnNotices(async function* () {
        const created = await askAs("admin", {
          method: "POST",
          path: MANAGE,
          body: { ...SINGLE_EVENT, clubId: b.id, club_id: b.id },
        });
        yield created;
        const { id } = dataOf<{ event: { id: string } }>(created).event;
        const [row] = await readRowsAsService(service, "events", {
          column: "id",
          value: id,
        });
        expect(row?.club_id).toBe(a.id);

        yield await askAs("committee", {
          method: "PATCH",
          path: `${MANAGE}/${id}`,
          body: { startTime: "18:00" },
        });
        yield await askAs("coach", {
          method: "PUT",
          path: `${EVENTS}/${id}/video`,
          body: { url: "https://youtu.be/aislamiento" },
        });
        yield await askAs("player", {
          method: "PUT",
          path: `${EVENTS}/${id}/rsvp`,
          body: { response: "yes" },
        });
        yield await askAs("coach", {
          method: "POST",
          path: `${TEAMS}/${id}/auto-balance`,
        });
        yield await askAs("coach", {
          method: "POST",
          path: `${TEAMS}/${id}/publication`,
        });
        yield await askAs("admin", {
          method: "POST",
          path: `${MANAGE}/${id}/cancellation`,
        });
      });
    });

    it("una serie, de crearla a cancelarla, no escribe ni avisa en B", async () => {
      await expectOnlyOwnNotices(async function* () {
        const created = await askAs("admin", {
          method: "POST",
          path: MANAGE,
          body: WEEKLY_SERIES,
        });
        yield created;
        const { id } = dataOf<{ series: { id: string } }>(created).series;

        yield await askAs("admin", {
          method: "PATCH",
          path: `${SERIES}/${id}`,
          body: { startTime: "18:00" },
        });
        yield await askAs("admin", {
          method: "POST",
          path: `${SERIES}/${id}/cancellation`,
        });
      });
    });

    it.each(ATTACKERS)(
      "POST events/manage/uploads del $attacker de A no deja nada en B",
      async ({ key, attacker }) => {
        const image = await sharp({
          create: { width: 8, height: 8, channels: 3, background: "#1c6ea4" },
        })
          .png()
          .toBuffer();
        const [ownFiles, foreignFiles] = await Promise.all(
          [a, b].map((club) => listClubFiles(service, club.id)),
        );

        const answer = await expectNothingWritten(service, [b], () =>
          askAs(key, {
            method: "POST",
            path: `${UPLOADS}?clubId=${b.id}`,
            body: new Uint8Array(image),
            headers: { "content-type": "image/png" },
          }),
        );

        expect(answer.status, answer.body).toBe(
          expectedStatus(key, 201, ORGANIZERS),
        );
        expectNoTraceOf(b, answer, `POST ${UPLOADS} como ${attacker}`);
        expect(await listClubFiles(service, b.id)).toEqual(foreignFiles);
        if (answer.status === 201) {
          const { id } = dataOf<{ id: string }>(answer);
          const added = (await listClubFiles(service, a.id)).filter(
            (file) => !ownFiles?.includes(file),
          );
          const paths = ["large", "thumb"].map(
            (variant) => `${a.id}/${id}-${variant}.webp`,
          );
          const { error } = await service.storage
            .from(COVERS_BUCKET)
            .remove(paths);
          expect(error).toBeNull();
          expect([...added].sort()).toEqual(
            paths.map((path) => `${COVERS_BUCKET}/${path}`),
          );
        }
      },
    );
  });
});
