import {
  type DomainRoutes,
  notAllowed,
  pending,
} from "../../support/isolation-inventory";

export const authRoutes: DomainRoutes<"auth"> = {
  "auth/account": {
    GET: pending(11),
    PATCH: pending(11),
    ...notAllowed("POST", "PUT", "DELETE"),
  },
  "auth/account/guardian-consent": {
    POST: pending(11),
    ...notAllowed("GET", "PUT", "PATCH", "DELETE"),
  },
  "auth/confirmation-email": {
    POST: pending(11),
    ...notAllowed("GET", "PUT", "PATCH", "DELETE"),
  },
  "auth/password-recovery": {
    POST: pending(11),
    ...notAllowed("GET", "PUT", "PATCH", "DELETE"),
  },
  "auth/password-reset": {
    POST: pending(11),
    ...notAllowed("GET", "PUT", "PATCH", "DELETE"),
  },
  "auth/register": {
    POST: pending(11),
    ...notAllowed("GET", "PUT", "PATCH", "DELETE"),
  },
  "auth/session": {
    POST: pending(11),
    DELETE: pending(11),
    ...notAllowed("GET", "PUT", "PATCH"),
  },
};
