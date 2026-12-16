import {
  coveredBy,
  type DomainRoutes,
  notAllowed,
} from "../../support/isolation-inventory";

const covered = coveredBy("tests/isolation/evaluations.isolation.test.ts");

export const evaluationsRoutes: DomainRoutes<"evaluations"> = {
  evaluations: {
    GET: covered,
    ...notAllowed("POST", "PUT", "PATCH", "DELETE"),
  },
  "evaluations/[id]": {
    GET: covered,
    POST: covered,
    PUT: covered,
    ...notAllowed("PATCH", "DELETE"),
  },
  "evaluations/[id]/refresh": {
    POST: covered,
    ...notAllowed("GET", "PUT", "PATCH", "DELETE"),
  },
  "evaluations/categories": {
    GET: covered,
    POST: covered,
    ...notAllowed("PUT", "PATCH", "DELETE"),
  },
  "evaluations/categories/[id]": {
    PATCH: covered,
    ...notAllowed("GET", "POST", "PUT", "DELETE"),
  },
  "evaluations/categories/order": {
    PUT: covered,
    ...notAllowed("GET", "POST", "PATCH", "DELETE"),
  },
};
