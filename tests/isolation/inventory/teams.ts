import {
  type DomainRoutes,
  notAllowed,
  pending,
} from "../../support/isolation-inventory";

export const teamsRoutes: DomainRoutes<"teams"> = {
  teams: { GET: pending(13), ...notAllowed("POST", "PUT", "PATCH", "DELETE") },
  "teams/[eventId]": {
    GET: pending(13),
    PUT: pending(13),
    ...notAllowed("POST", "PATCH", "DELETE"),
  },
  "teams/[eventId]/auto-balance": {
    POST: pending(13),
    ...notAllowed("GET", "PUT", "PATCH", "DELETE"),
  },
  "teams/[eventId]/publication": {
    POST: pending(13),
    ...notAllowed("GET", "PUT", "PATCH", "DELETE"),
  },
};
