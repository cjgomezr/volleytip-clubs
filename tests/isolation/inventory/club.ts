import {
  type DomainRoutes,
  notAllowed,
  pending,
} from "../../support/isolation-inventory";

export const clubRoutes: DomainRoutes<"club"> = {
  "club/common-countries": {
    GET: pending(14),
    ...notAllowed("POST", "PUT", "PATCH", "DELETE"),
  },
  "club/positions": {
    GET: pending(14),
    ...notAllowed("POST", "PUT", "PATCH", "DELETE"),
  },
  "club/session-packs": {
    GET: pending(14),
    PUT: pending(14),
    ...notAllowed("POST", "PATCH", "DELETE"),
  },
  "club/settings": {
    GET: pending(14),
    PATCH: pending(14),
    ...notAllowed("POST", "PUT", "DELETE"),
  },
  "club/settings/logo": {
    PUT: pending(14),
    DELETE: pending(14),
    ...notAllowed("GET", "POST", "PATCH"),
  },
  "club/settings/positions": {
    GET: pending(14),
    POST: pending(14),
    ...notAllowed("PUT", "PATCH", "DELETE"),
  },
  "club/settings/positions/[id]": {
    PATCH: pending(14),
    ...notAllowed("GET", "POST", "PUT", "DELETE"),
  },
  "club/settings/positions/order": {
    PUT: pending(14),
    ...notAllowed("GET", "POST", "PATCH", "DELETE"),
  },
  "club/settings/sign-in-texts": {
    GET: pending(14),
    PUT: pending(14),
    ...notAllowed("POST", "PATCH", "DELETE"),
  },
  "club/settings/social-links": {
    GET: pending(14),
    PUT: pending(14),
    ...notAllowed("POST", "PATCH", "DELETE"),
  },
  "club/team-labels": {
    GET: pending(14),
    PATCH: pending(14),
    ...notAllowed("POST", "PUT", "DELETE"),
  },
};
