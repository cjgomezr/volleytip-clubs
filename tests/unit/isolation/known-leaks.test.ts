// @vitest-environment node
import { describe, expect, it } from "vitest";
import { expectIsolated, type KnownLeak } from "../../isolation/known-leaks";

const CASE = "GET /api/v1/groups · listados";
const LEAKS: readonly KnownLeak[] = [{ caso: CASE, issue: 99 }];

async function findNothing(): Promise<void> {
  expect([]).toEqual([]);
}

async function findForeignRow(): Promise<void> {
  expect(["fila de B"]).toEqual([]);
}

describe("expectIsolated", () => {
  it("pasa cuando un caso sin fuga conocida no encuentra nada", async () => {
    await expect(
      expectIsolated(CASE, findNothing, []),
    ).resolves.toBeUndefined();
  });

  it("falla con lo que apareció cuando la fuga no está anotada", async () => {
    await expect(expectIsolated(CASE, findForeignRow, [])).rejects.toThrow(
      "to deeply equal",
    );
  });

  it("pasa mientras la fuga anotada sigue ahí", async () => {
    await expect(
      expectIsolated(CASE, findForeignRow, LEAKS),
    ).resolves.toBeUndefined();
  });

  it("falla y pide quitarla cuando la fuga anotada ya no está", async () => {
    await expect(expectIsolated(CASE, findNothing, LEAKS)).rejects.toThrow(
      `la fuga #99 de "${CASE}" ya no está: quítala de tests/isolation/known-leaks.ts`,
    );
  });

  it("no toma por fuga un fallo que no es de la comprobación", async () => {
    const loseConnection = async (): Promise<void> => {
      throw new TypeError("fetch failed");
    };

    await expect(expectIsolated(CASE, loseConnection, LEAKS)).rejects.toThrow(
      "fetch failed",
    );
  });
});
