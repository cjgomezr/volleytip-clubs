// @vitest-environment node
import sharp from "sharp";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { createServiceRoleClient } from "@/lib/supabase/service-client";
import {
  ACTIVE_ATTACKERS,
  type ApiRequest,
  ask,
  ATTACKERS,
  type AttackerKey,
  clientOf,
  dataOf,
  expectClubsIntact,
  expectNoTraceOf,
  expectSameAnswerAsUnknown,
  expectUnchangedByNewClub,
  OUTSIDERS,
} from "../support/cross-club-attack";
import { readRowsAsService, type Row } from "../support/direct-session";
import type { TestClub } from "../support/two-clubs";
import { describeWithTwoClubs } from "../support/two-clubs-context";

/** Lo propio de cada socio, atacado por la API desde cada rol de A (#11).
 * Ninguno de estos endpoints recibe de quién es lo que pide: sale de la
 * sesión. El ataque es mandarlo igual y comprobar que no cuenta. */

const ACCOUNT = "/api/v1/account";
const PROFILE = `${ACCOUNT}/profile`;
const PHOTO = `${PROFILE}/photo`;
const NEWS_SEEN = `${ACCOUNT}/news-seen`;
const OWN_LISTINGS = [`${ACCOUNT}/groups`, `${ACCOUNT}/attendance`] as const;
/** Los nombres con los que alguien probaría a pedir lo de otro. */
const TARGET_PARAMS = ["userId", "memberId"] as const;
const PHOTO_BUCKET = "member-photos";

const expectedStatus = (key: AttackerKey, reachedStatus: number): number =>
  OUTSIDERS.some((outsider) => outsider.key === key) ? 401 : reachedStatus;

describeWithTwoClubs("account", ({ clubs, appUrl }) => {
  const service = createServiceRoleClient(process.env);
  const { a, b } = clubs;
  const asMemberOfA = (key: AttackerKey) => clientOf(appUrl, a, key);
  const foreignUserId = b.members.player.userId;

  function rowsOf(table: string, club: TestClub): Promise<readonly Row[]> {
    return readRowsAsService(service, table, {
      column: "club_id",
      value: club.id,
    });
  }

  describe.each(OWN_LISTINGS)("%s · listados", (path) => {
    it.each(ATTACKERS)(
      "no enseña nada de B al $attacker de A",
      async ({ key, attacker }) => {
        const answer = await ask(asMemberOfA(key), { method: "GET", path });

        expect(answer.status).toBe(expectedStatus(key, 200));
        expectNoTraceOf(b, answer, `GET ${path} como ${attacker}`);
      },
    );

    it.each(
      TARGET_PARAMS.flatMap((param) =>
        ATTACKERS.map((attacker) => ({ ...attacker, param })),
      ),
    )(
      "con ?$param de un socio de B responde lo mismo de siempre al $attacker de A",
      async ({ key, attacker, param }) => {
        const own = await ask(asMemberOfA(key), { method: "GET", path });

        const answer = await expectSameAnswerAsUnknown(asMemberOfA(key), {
          attacker,
          foreign: foreignUserId,
          requestFor: (id) => ({
            method: "GET",
            path: `${path}?${param}=${id}`,
          }),
        });

        expect(answer).toEqual(own);
      },
    );
  });

  it("los listados de A no cambian con un club recién creado", async () => {
    await expectUnchangedByNewClub(
      OWN_LISTINGS.map((path) => ({
        client: asMemberOfA("player"),
        request: { method: "GET", path },
      })),
    );
  });

  it("account/groups devuelve a la Player justo los grupos de A", async () => {
    const answer = await ask(asMemberOfA("player"), {
      method: "GET",
      path: `${ACCOUNT}/groups`,
    });

    const { groups } = dataOf<{ groups: { id: string }[] }>(answer);
    expect(groups.map(({ id }) => id).sort()).toEqual(
      (await rowsOf("groups", a)).map(({ id }) => String(id)).sort(),
    );
  });

  it("account/attendance cuenta a la Player sólo las sesiones de A", async () => {
    const answer = await ask(asMemberOfA("player"), {
      method: "GET",
      path: `${ACCOUNT}/attendance`,
    });

    const ownSessions = await rowsOf("attendance_records", a);
    expect(dataOf(answer)).toEqual({
      kind: "rate",
      percent: 100,
      sessions: ownSessions.length,
    });
  });

  describe("account/news-seen · identificador de otro club en el cuerpo", () => {
    it.each(ATTACKERS)(
      "el $attacker de A no marca la visita de un socio de B",
      async ({ key, attacker }) => {
        const answer = await expectClubsIntact(service, [b], () =>
          expectSameAnswerAsUnknown(asMemberOfA(key), {
            attacker,
            foreign: foreignUserId,
            requestFor: (userId) => ({
              method: "POST",
              path: `${NEWS_SEEN}?userId=${userId}`,
              body: { userId, clubId: b.id },
            }),
          }),
        );

        expect(answer.status).toBe(expectedStatus(key, 204));
      },
    );
  });

  describe("account/profile · identificador de otro club en el cuerpo", () => {
    const ownProfile = (key: AttackerKey) => ({
      fullName: `Socio ${key} ${a.marker}`,
      country: "AU",
      positionId: null,
      experienceLevel: null,
      gender: null,
      phone: null,
      emergencyContact: null,
    });
    let foreignPositionId: string;

    beforeAll(async () => {
      foreignPositionId = String((await rowsOf("club_positions", b))[0]?.id);
    });

    it.each(ATTACKERS)(
      "el $attacker de A no puede ponerse una posición de B",
      async ({ key, attacker }) => {
        const answer = await expectClubsIntact(service, [a, b], () =>
          expectSameAnswerAsUnknown(asMemberOfA(key), {
            attacker,
            foreign: foreignPositionId,
            requestFor: (positionId) => ({
              method: "PATCH",
              path: PROFILE,
              body: { ...ownProfile(key), positionId },
            }),
          }),
        );

        expect(answer.status, answer.body).toBe(expectedStatus(key, 400));
        expect(answer.body.includes("position_unknown")).toBe(
          answer.status === 400,
        );
      },
    );

    it.each(
      ["userId", "clubId"].flatMap((field) =>
        ATTACKERS.map((attacker) => ({ ...attacker, field })),
      ),
    )(
      "el $attacker de A no puede dirigir el cambio a B con $field",
      async ({ key, attacker, field }) => {
        const answer = await expectClubsIntact(service, [a, b], () =>
          expectSameAnswerAsUnknown(asMemberOfA(key), {
            attacker,
            foreign: field === "clubId" ? b.id : foreignUserId,
            requestFor: (value) => ({
              method: "PATCH",
              path: PROFILE,
              body: { ...ownProfile(key), [field]: value },
            }),
          }),
        );

        expect(answer.status, answer.body).toBe(expectedStatus(key, 400));
      },
    );

    it.each(ACTIVE_ATTACKERS)(
      "el $attacker de A que guarda su perfil recibe el suyo y no toca B",
      async ({ key, attacker }) => {
        const answer = await expectClubsIntact(service, [b], () =>
          ask(asMemberOfA(key), {
            method: "PATCH",
            path: PROFILE,
            body: ownProfile(key),
          }),
        );

        expect(dataOf(answer)).toMatchObject(ownProfile(key));
        expectNoTraceOf(b, answer, `PATCH ${PROFILE} como ${attacker}`);
      },
    );
  });

  describe("account/profile/photo · identificador de otro club", () => {
    const { coach } = a.members;
    let photo: Uint8Array<ArrayBuffer>;

    async function photoFilesOf(userId: string): Promise<readonly string[]> {
      const { data, error } = await service.storage
        .from(PHOTO_BUCKET)
        .list(userId);
      expect(error).toBeNull();
      return data!.map(({ name }) => name).sort();
    }

    async function expectForeignPhotoIntact<Result>(
      attack: () => Promise<Result>,
    ): Promise<Result> {
      const before = await photoFilesOf(foreignUserId);
      expect(before, "B no tiene foto: no hay qué atacar").not.toEqual([]);
      const result = await expectClubsIntact(service, [b], attack);
      expect(await photoFilesOf(foreignUserId)).toEqual(before);
      return result;
    }

    beforeAll(async () => {
      photo = new Uint8Array(
        await sharp({
          create: { width: 2, height: 2, channels: 3, background: "#1c6ea4" },
        })
          .webp()
          .toBuffer(),
      );
    });

    afterEach(async () => {
      // La Coach de A no tiene foto en la siembra.
      const answer = await ask(asMemberOfA("coach"), {
        method: "DELETE",
        path: PHOTO,
      });
      expect(answer.status).toBe(204);
    });

    const photoRequest = (
      method: "PUT" | "DELETE",
      path: string,
    ): ApiRequest =>
      method === "PUT"
        ? {
            method,
            path,
            body: photo,
            headers: { "content-type": "image/webp" },
          }
        : { method, path };

    it.each(
      (["PUT", "DELETE"] as const).flatMap((method) =>
        TARGET_PARAMS.flatMap((param) =>
          ATTACKERS.map((attacker) => ({ ...attacker, method, param })),
        ),
      ),
    )(
      "$method con ?$param de un socio de B no alcanza su foto como $attacker de A",
      async ({ key, attacker, method, param }) => {
        const answer = await expectForeignPhotoIntact(() =>
          expectSameAnswerAsUnknown(asMemberOfA(key), {
            attacker,
            foreign: foreignUserId,
            requestFor: (id) => photoRequest(method, `${PHOTO}?${param}=${id}`),
          }),
        );

        expect(answer.status, answer.body).toBe(expectedStatus(key, 403));
      },
    );

    it("PUT guarda la foto de la Coach de A en su carpeta y no toca B", async () => {
      const answer = await expectForeignPhotoIntact(() =>
        ask(asMemberOfA("coach"), photoRequest("PUT", PHOTO)),
      );

      expect(answer.status, answer.body).toBe(200);
      expect(answer.body).toContain(coach.userId);
      expectNoTraceOf(b, answer, `PUT ${PHOTO} como Coach`);
    });

    it("DELETE borra sólo la foto de quien llama", async () => {
      const asCoach = asMemberOfA("coach");
      await ask(asCoach, photoRequest("PUT", PHOTO));

      const answer = await expectForeignPhotoIntact(() =>
        ask(asCoach, photoRequest("DELETE", PHOTO)),
      );

      expect(answer.status).toBe(204);
      expect(await photoFilesOf(coach.userId)).toEqual([]);
    });
  });
});
