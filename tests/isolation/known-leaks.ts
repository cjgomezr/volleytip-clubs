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

export const KNOWN_TABLE_READ_LEAKS: readonly KnownTableReadLeak[] = [
  { table: "clubs", reader: "sin sesión", issue: 19 },
  { table: "clubs", reader: "con sesión", issue: 19 },
  { table: "club_sign_in_texts", reader: "sin sesión", issue: 19 },
  { table: "club_sign_in_texts", reader: "con sesión", issue: 19 },
  { table: "club_social_links", reader: "sin sesión", issue: 19 },
  { table: "club_social_links", reader: "con sesión", issue: 19 },
];
