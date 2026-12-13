import {
  type DomainRoutes,
  notAllowed,
  pending,
} from "../../support/isolation-inventory";

export const leviesRoutes: DomainRoutes<"levies"> = {
  levies: { GET: pending(16), ...notAllowed("POST", "PUT", "PATCH", "DELETE") },
  "levies/[priceId]/checkout": {
    POST: pending(16),
    ...notAllowed("GET", "PUT", "PATCH", "DELETE"),
  },
  "levies/[priceId]/payers": {
    GET: pending(16),
    ...notAllowed("POST", "PUT", "PATCH", "DELETE"),
  },
  "levies/products/[productId]/buyers": {
    GET: pending(16),
    ...notAllowed("POST", "PUT", "PATCH", "DELETE"),
  },
  "levies/sales": {
    GET: pending(16),
    ...notAllowed("POST", "PUT", "PATCH", "DELETE"),
  },
};
