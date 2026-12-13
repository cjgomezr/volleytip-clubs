import type { AppClient } from "./two-clubs-app-client";

/** La firma lleva la hora a la que se hizo, así que dos respuestas iguales de
 * dos segundos distintos no lo parecen. */
const SIGNATURE = /token=[^"&\s]+/g;

/** El mismo cliente, sin la firma de las direcciones de Storage: para comparar
 * dos respuestas que llevan fotos. La ruta del archivo se queda. */
export function withoutSignatures(client: AppClient): AppClient {
  return async (path, init) => {
    const response = await client(path, init);
    const body = await response.text();
    return new Response(
      body === "" ? null : body.replace(SIGNATURE, "token=<firma>"),
      { status: response.status, headers: response.headers },
    );
  };
}
