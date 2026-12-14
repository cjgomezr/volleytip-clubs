import {
  coveredBy,
  type DomainRoutes,
  notAllowed,
} from "../../support/isolation-inventory";

const covered = coveredBy("tests/isolation/role-requests.isolation.test.ts");

export const roleRequestsRoutes: DomainRoutes<"role-requests"> = {
  "role-requests": {
    GET: covered,
    POST: covered,
    ...notAllowed("PUT", "PATCH", "DELETE"),
  },
  "role-requests/[id]/decision": {
    POST: covered,
    ...notAllowed("GET", "PUT", "PATCH", "DELETE"),
  },
};
