import {
  coveredBy,
  type DomainRoutes,
  notAllowed,
} from "../../support/isolation-inventory";

const covered = coveredBy("tests/isolation/account.isolation.test.ts");

export const accountRoutes: DomainRoutes<"account"> = {
  "account/attendance": {
    GET: covered,
    ...notAllowed("POST", "PUT", "PATCH", "DELETE"),
  },
  "account/groups": {
    GET: covered,
    ...notAllowed("POST", "PUT", "PATCH", "DELETE"),
  },
  "account/news-seen": {
    POST: covered,
    ...notAllowed("GET", "PUT", "PATCH", "DELETE"),
  },
  "account/profile": {
    PATCH: covered,
    ...notAllowed("GET", "POST", "PUT", "DELETE"),
  },
  "account/profile/photo": {
    PUT: covered,
    DELETE: covered,
    ...notAllowed("GET", "POST", "PATCH"),
  },
};
