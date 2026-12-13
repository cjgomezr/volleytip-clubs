import {
  type DomainRoutes,
  notAllowed,
  pending,
} from "../../support/isolation-inventory";

export const stripeRoutes: DomainRoutes<"stripe"> = {
  "stripe/webhook": {
    POST: pending(16),
    ...notAllowed("GET", "PUT", "PATCH", "DELETE"),
  },
};
