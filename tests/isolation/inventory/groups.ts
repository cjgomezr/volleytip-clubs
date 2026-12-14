import {
  coveredBy,
  type DomainRoutes,
  notAllowed,
} from "../../support/isolation-inventory";

const covered = coveredBy("tests/isolation/groups.isolation.test.ts");

export const groupsRoutes: DomainRoutes<"groups"> = {
  groups: {
    GET: covered,
    POST: covered,
    ...notAllowed("PUT", "PATCH", "DELETE"),
  },
  "groups/[id]": {
    PATCH: covered,
    DELETE: covered,
    ...notAllowed("GET", "POST", "PUT"),
  },
  "groups/[id]/audience": {
    GET: covered,
    ...notAllowed("POST", "PUT", "PATCH", "DELETE"),
  },
  "groups/[id]/candidates": {
    GET: covered,
    ...notAllowed("POST", "PUT", "PATCH", "DELETE"),
  },
  "groups/[id]/members": {
    GET: covered,
    POST: covered,
    ...notAllowed("PUT", "PATCH", "DELETE"),
  },
  "groups/[id]/members/[userId]": {
    PUT: covered,
    DELETE: covered,
    ...notAllowed("GET", "POST", "PATCH"),
  },
};
