import {
  type DomainRoutes,
  notAllowed,
  pending,
} from "../../support/isolation-inventory";

export const membershipRoutes: DomainRoutes<"membership"> = {
  membership: {
    GET: pending(16),
    ...notAllowed("POST", "PUT", "PATCH", "DELETE"),
  },
  "membership/card": {
    POST: pending(16),
    ...notAllowed("GET", "PUT", "PATCH", "DELETE"),
  },
  "membership/checkout": {
    POST: pending(16),
    ...notAllowed("GET", "PUT", "PATCH", "DELETE"),
  },
  "membership/payments/[paymentId]/receipt": {
    GET: pending(16),
    ...notAllowed("POST", "PUT", "PATCH", "DELETE"),
  },
  "membership/plan": {
    POST: pending(16),
    PUT: pending(16),
    DELETE: pending(16),
    ...notAllowed("GET", "PATCH"),
  },
  "membership/prices": {
    GET: pending(16),
    ...notAllowed("POST", "PUT", "PATCH", "DELETE"),
  },
  "membership/retry-payment": {
    POST: pending(16),
    ...notAllowed("GET", "PUT", "PATCH", "DELETE"),
  },
  "membership/session-packs/checkout": {
    POST: pending(16),
    ...notAllowed("GET", "PUT", "PATCH", "DELETE"),
  },
};
