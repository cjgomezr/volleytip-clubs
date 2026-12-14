import {
  coveredBy,
  type DomainRoutes,
  notAllowed,
} from "../../support/isolation-inventory";

const covered = coveredBy("tests/isolation/search.isolation.test.ts");

export const searchRoutes: DomainRoutes<"search"> = {
  search: { GET: covered, ...notAllowed("POST", "PUT", "PATCH", "DELETE") },
};
