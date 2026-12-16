import {
  coveredBy,
  type DomainRoutes,
  notAllowed,
} from "../../support/isolation-inventory";

const covered = coveredBy("tests/isolation/levies.isolation.test.ts");

export const leviesRoutes: DomainRoutes<"levies"> = {
  levies: { GET: covered, ...notAllowed("POST", "PUT", "PATCH", "DELETE") },
  "levies/[priceId]/checkout": {
    POST: covered,
    ...notAllowed("GET", "PUT", "PATCH", "DELETE"),
  },
  "levies/[priceId]/payers": {
    GET: covered,
    ...notAllowed("POST", "PUT", "PATCH", "DELETE"),
  },
  "levies/products/[productId]/buyers": {
    GET: covered,
    ...notAllowed("POST", "PUT", "PATCH", "DELETE"),
  },
  "levies/sales": {
    GET: covered,
    ...notAllowed("POST", "PUT", "PATCH", "DELETE"),
  },
};
