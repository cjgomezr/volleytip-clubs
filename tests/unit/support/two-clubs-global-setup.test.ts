import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { removeOrFailRun } from "../../support/two-clubs-global-setup";

describe("el cierre de la suite de aislamiento", () => {
  let previousExitCode: typeof process.exitCode;

  beforeEach(() => {
    previousExitCode = process.exitCode;
    process.exitCode = undefined;
  });
  afterEach(() => {
    process.exitCode = previousExitCode;
  });

  it("deja la corrida en rojo si quedan clubes sin borrar", async () => {
    await expect(
      removeOrFailRun(async () => "groups: permiso denegado"),
    ).rejects.toThrow(/groups: permiso denegado/);

    expect(process.exitCode).toBe(1);
  });

  it("no toca el resultado si lo borró todo", async () => {
    await removeOrFailRun(async () => null);

    expect(process.exitCode).toBeUndefined();
  });
});
