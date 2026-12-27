/**
 * Las fugas que la suite de aislamiento ha encontrado y siguen abiertas (RF-9
 * del PRD de V1). Cada una lleva el issue que la arregla.
 *
 * Mientras una fuga está aquí, su caso afirma que sigue ahí. Al arreglarla, el
 * caso falla hasta que se quita de la lista.
 */

/** Una lectura directa de una tabla que enseña filas de otro club. */
export type KnownTableReadLeak = {
  readonly table: string;
  readonly reader: "sin sesión" | "con sesión";
  readonly issue: number;
};

export const KNOWN_TABLE_READ_LEAKS: readonly KnownTableReadLeak[] = [];

/** Un caso de la suite contra la API que encuentra algo de otro club. */
export type KnownLeak = { readonly caso: string; readonly issue: number };

/** Los nombres de los casos, que comparten el test y la lista. */
export const FOREIGN_EMAIL_ON_NEW_MEMBER =
  "POST /api/v1/members · correo de un socio de otro club";
export const FOREIGN_EMAIL_REQUEST_ID =
  "POST /api/v1/directory/emails · requestId de un envío de otro club";
export const FOREIGN_EMAIL_QUOTA =
  "GET /api/v1/directory/emails · cupo gastado por otro club";

export const FOREIGN_EXERCISE_PHOTO =
  "training-exercise-images · foto de un ejercicio de otro club";

export const KNOWN_LEAKS: readonly KnownLeak[] = [
  { caso: FOREIGN_EXERCISE_PHOTO, issue: 46 },
];

function isAssertionFailure(thrown: unknown): boolean {
  return thrown instanceof Error && thrown.name === "AssertionError";
}

/** Corre la comprobación de un caso. Si su fuga es conocida, afirma lo
 * contrario: que la comprobación sigue fallando. Un fallo que no sale de un
 * `expect` (la red, la siembra) no es la fuga, y se relanza. */
export async function expectIsolated(
  caso: string,
  check: () => Promise<void>,
  leaks: readonly KnownLeak[] = KNOWN_LEAKS,
): Promise<void> {
  const leak = leaks.find((known) => known.caso === caso);
  if (leak === undefined) {
    await check();
    return;
  }
  try {
    await check();
  } catch (failure) {
    if (isAssertionFailure(failure)) {
      return;
    }
    throw failure;
  }
  throw new Error(
    `la fuga #${leak.issue} de "${caso}" ya no está: quítala de tests/isolation/known-leaks.ts`,
  );
}
