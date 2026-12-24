import {
  coveredBy,
  type DomainRoutes,
  notAllowed,
} from "../../support/isolation-inventory";

const covered = coveredBy("tests/isolation/club.isolation.test.ts");

export const clubRoutes: DomainRoutes<"club"> = {
  "club/common-countries": {
    GET: covered,
    ...notAllowed("POST", "PUT", "PATCH", "DELETE"),
  },
  "club/positions": {
    GET: covered,
    ...notAllowed("POST", "PUT", "PATCH", "DELETE"),
  },
  "club/session-packs": {
    GET: covered,
    PUT: covered,
    ...notAllowed("POST", "PATCH", "DELETE"),
  },
  "club/settings": {
    GET: covered,
    PATCH: covered,
    ...notAllowed("POST", "PUT", "DELETE"),
  },
  "club/settings/logo": {
    PUT: covered,
    DELETE: covered,
    ...notAllowed("GET", "POST", "PATCH"),
  },
  "club/settings/positions": {
    GET: covered,
    POST: covered,
    ...notAllowed("PUT", "PATCH", "DELETE"),
  },
  "club/settings/positions/[id]": {
    PATCH: covered,
    ...notAllowed("GET", "POST", "PUT", "DELETE"),
  },
  "club/settings/positions/order": {
    PUT: covered,
    ...notAllowed("GET", "POST", "PATCH", "DELETE"),
  },
  "club/settings/sign-in-texts": {
    GET: covered,
    PUT: covered,
    ...notAllowed("POST", "PATCH", "DELETE"),
  },
  "club/settings/social-links": {
    GET: covered,
    PUT: covered,
    ...notAllowed("POST", "PATCH", "DELETE"),
  },
  "club/team-labels": {
    GET: covered,
    PATCH: covered,
    ...notAllowed("POST", "PUT", "DELETE"),
  },
};
