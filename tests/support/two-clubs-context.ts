import { describe, inject, it } from "vitest";
import type { ClubRowCounts, TwoClubs } from "./two-clubs";

/** Lo que la siembra de la corrida deja a los tests de aislamiento. */
export type TwoClubsRun = {
  readonly clubs: TwoClubs;
  readonly appUrl: string;
  /** Las filas de cada club recién sembrado, antes de que ningún test escriba. */
  readonly rowCounts: { readonly a: ClubRowCounts; readonly b: ClubRowCounts };
  /** Las tablas que en este entorno no se pueden sembrar. */
  readonly unseededTables: readonly string[];
};

export type TwoClubsContext =
  | { readonly kind: "ready"; readonly run: TwoClubsRun }
  | { readonly kind: "skip"; readonly reason: string };

export const TWO_CLUBS_KEY = "twoClubs";

declare module "vitest" {
  export interface ProvidedContext {
    [TWO_CLUBS_KEY]: TwoClubsContext;
  }
}

/** `describe` para atacar la app con los dos clubes sembrados. Donde no los
 * hay (una máquina sin credenciales o sin la app arrancada) se salta, y el
 * nombre del salto dice qué falta; en CI el arranque ya habría fallado. */
export function describeWithTwoClubs(
  name: string,
  define: (run: TwoClubsRun) => void,
): void {
  const context = inject(TWO_CLUBS_KEY);
  if (context.kind === "skip") {
    describe.skip(`${name} (saltado: ${context.reason})`, () => {
      it("necesita los dos clubes de prueba", () => undefined);
    });
    return;
  }
  describe(name, () => define(context.run));
}
