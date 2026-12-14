/**
 * Un proveedor de correo de mentira para la app que ataca la suite de
 * aislamiento (#11). Se precarga en su proceso con
 * `NODE_OPTIONS="--require ./tests/support/fake-email-provider.cjs"`.
 *
 * Sin proveedor, la recuperación de contraseña contesta 503 antes de mirar la
 * base, y no habría nada que atacar. Las dos variables se ponen aquí y no en el
 * entorno para que nunca existan sin el doble: ningún correo sale de la
 * máquina.
 */

const RESEND_ORIGIN = "https://api.resend.com";

process.env.RESEND_API_KEY = "re_proveedor_de_mentira";
process.env.EMAIL_FROM = "pruebas@example.test";

const realFetch = globalThis.fetch;

/** La dirección pedida, en cualquiera de las tres formas que acepta `fetch`. */
function urlOf(input) {
  return input instanceof Request ? input.url : String(input);
}

globalThis.fetch = async function fetchWithoutEmails(input, init) {
  if (new URL(urlOf(input)).origin !== RESEND_ORIGIN) {
    return realFetch(input, init);
  }
  return Response.json({ id: "correo-de-mentira", data: [] });
};
