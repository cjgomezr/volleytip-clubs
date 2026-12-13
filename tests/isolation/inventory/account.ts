import {
  type DomainRoutes,
  notAllowed,
  pending,
} from "../../support/isolation-inventory";

export const accountRoutes: DomainRoutes<"account"> = {
  "account/attendance": {
    GET: pending(11),
    ...notAllowed("POST", "PUT", "PATCH", "DELETE"),
  },
  "account/groups": {
    GET: pending(11),
    ...notAllowed("POST", "PUT", "PATCH", "DELETE"),
  },
  "account/news-seen": {
    POST: pending(11),
    ...notAllowed("GET", "PUT", "PATCH", "DELETE"),
  },
  "account/profile": {
    PATCH: pending(11),
    ...notAllowed("GET", "POST", "PUT", "DELETE"),
  },
  "account/profile/photo": {
    PUT: pending(11),
    DELETE: pending(11),
    ...notAllowed("GET", "POST", "PATCH"),
  },
};
