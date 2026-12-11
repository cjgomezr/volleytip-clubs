/** Hace peticiones a la app arrancada con la sesión de un miembro. */
export type AppClient = (path: string, init?: RequestInit) => Promise<Response>;

/** `cookieHeader` es la sesión del miembro, o `null` para ir sin sesión. No
 * sigue redirecciones: una que mandara a la pantalla de entrada se leería
 * como un 200. */
export function createAppClient(
  appUrl: string,
  cookieHeader: string | null,
): AppClient {
  return (path, init = {}) => {
    const headers = new Headers(init.headers);
    if (cookieHeader !== null) {
      headers.set("cookie", cookieHeader);
    }
    return fetch(new URL(path, appUrl), {
      redirect: "manual",
      ...init,
      headers,
    });
  };
}
