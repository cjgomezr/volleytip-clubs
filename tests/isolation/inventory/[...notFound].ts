import { type DomainRoutes, exempt } from "../../support/isolation-inventory";

const NO_ENDPOINT = "Responde 404 a todo: no llega a ningún dato";

export const notFoundRoutes: DomainRoutes<"[...notFound]"> = {
  "[...notFound]": {
    GET: exempt(NO_ENDPOINT),
    POST: exempt(NO_ENDPOINT),
    PUT: exempt(NO_ENDPOINT),
    PATCH: exempt(NO_ENDPOINT),
    DELETE: exempt(NO_ENDPOINT),
  },
};
