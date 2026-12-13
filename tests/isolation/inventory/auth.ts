import {
  coveredBy,
  type DomainRoutes,
  notAllowed,
} from "../../support/isolation-inventory";

const covered = coveredBy("tests/isolation/auth.isolation.test.ts");

export const authRoutes: DomainRoutes<"auth"> = {
  "auth/account": {
    GET: covered,
    PATCH: covered,
    ...notAllowed("POST", "PUT", "DELETE"),
  },
  "auth/account/guardian-consent": {
    POST: covered,
    ...notAllowed("GET", "PUT", "PATCH", "DELETE"),
  },
  "auth/confirmation-email": {
    POST: covered,
    ...notAllowed("GET", "PUT", "PATCH", "DELETE"),
  },
  "auth/password-recovery": {
    POST: covered,
    ...notAllowed("GET", "PUT", "PATCH", "DELETE"),
  },
  "auth/password-reset": {
    POST: covered,
    ...notAllowed("GET", "PUT", "PATCH", "DELETE"),
  },
  "auth/register": {
    POST: covered,
    ...notAllowed("GET", "PUT", "PATCH", "DELETE"),
  },
  "auth/session": {
    POST: covered,
    DELETE: covered,
    ...notAllowed("GET", "PUT", "PATCH"),
  },
};
