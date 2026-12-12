import {
  type DomainRoutes,
  notAllowed,
  pending,
} from "../../support/isolation-inventory";

export const roleRequestsRoutes: DomainRoutes<"role-requests"> = {
  "role-requests": {
    GET: pending(11),
    POST: pending(11),
    ...notAllowed("PUT", "PATCH", "DELETE"),
  },
  "role-requests/[id]/decision": {
    POST: pending(11),
    ...notAllowed("GET", "PUT", "PATCH", "DELETE"),
  },
};
