import {
  coveredBy,
  type DomainRoutes,
  notAllowed,
} from "../../support/isolation-inventory";

const covered = coveredBy("tests/isolation/teams.isolation.test.ts");

export const teamsRoutes: DomainRoutes<"teams"> = {
  teams: { GET: covered, ...notAllowed("POST", "PUT", "PATCH", "DELETE") },
  "teams/[eventId]": {
    GET: covered,
    PUT: covered,
    ...notAllowed("POST", "PATCH", "DELETE"),
  },
  "teams/[eventId]/auto-balance": {
    POST: covered,
    ...notAllowed("GET", "PUT", "PATCH", "DELETE"),
  },
  "teams/[eventId]/publication": {
    POST: covered,
    ...notAllowed("GET", "PUT", "PATCH", "DELETE"),
  },
};
