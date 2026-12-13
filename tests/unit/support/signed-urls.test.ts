// @vitest-environment node
import { describe, expect, it } from "vitest";
import { withoutSignatures } from "../../support/signed-urls";

describe("withoutSignatures", () => {
  it("quita la firma y deja la ruta del archivo", async () => {
    const client = withoutSignatures(async () =>
      Response.json({ photoUrl: "http://base/sign/fotos/1.webp?token=ab.c-d" }),
    );

    const response = await client("/api/v1/directory");

    expect(await response.json()).toEqual({
      photoUrl: "http://base/sign/fotos/1.webp?token=<firma>",
    });
  });

  it("conserva el código de una respuesta sin cuerpo", async () => {
    const client = withoutSignatures(
      async () => new Response(null, { status: 204 }),
    );

    expect((await client("/api/v1/groups/1")).status).toBe(204);
  });
});
