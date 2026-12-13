import {
  type DomainRoutes,
  notAllowed,
  pending,
} from "../../support/isolation-inventory";

export const groupsRoutes: DomainRoutes<"groups"> = {
  groups: {
    GET: pending(12),
    POST: pending(12),
    ...notAllowed("PUT", "PATCH", "DELETE"),
  },
  "groups/[id]": {
    PATCH: pending(12),
    DELETE: pending(12),
    ...notAllowed("GET", "POST", "PUT"),
  },
  "groups/[id]/audience": {
    GET: pending(12),
    ...notAllowed("POST", "PUT", "PATCH", "DELETE"),
  },
  "groups/[id]/candidates": {
    GET: pending(12),
    ...notAllowed("POST", "PUT", "PATCH", "DELETE"),
  },
  "groups/[id]/members": {
    GET: pending(12),
    POST: pending(12),
    ...notAllowed("PUT", "PATCH", "DELETE"),
  },
  "groups/[id]/members/[userId]": {
    PUT: pending(12),
    DELETE: pending(12),
    ...notAllowed("GET", "POST", "PATCH"),
  },
};
