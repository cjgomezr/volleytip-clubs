import {
  type DomainRoutes,
  notAllowed,
  pending,
} from "../../support/isolation-inventory";

export const evaluationsRoutes: DomainRoutes<"evaluations"> = {
  evaluations: {
    GET: pending(13),
    ...notAllowed("POST", "PUT", "PATCH", "DELETE"),
  },
  "evaluations/[id]": {
    GET: pending(13),
    POST: pending(13),
    PUT: pending(13),
    ...notAllowed("PATCH", "DELETE"),
  },
  "evaluations/[id]/refresh": {
    POST: pending(13),
    ...notAllowed("GET", "PUT", "PATCH", "DELETE"),
  },
  "evaluations/categories": {
    GET: pending(13),
    POST: pending(13),
    ...notAllowed("PUT", "PATCH", "DELETE"),
  },
  "evaluations/categories/[id]": {
    PATCH: pending(13),
    ...notAllowed("GET", "POST", "PUT", "DELETE"),
  },
  "evaluations/categories/order": {
    PUT: pending(13),
    ...notAllowed("GET", "POST", "PATCH", "DELETE"),
  },
};
