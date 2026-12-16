import {
  coveredBy,
  type DomainRoutes,
  notAllowed,
} from "../../support/isolation-inventory";

export const stripeRoutes: DomainRoutes<"stripe"> = {
  "stripe/webhook": {
    POST: coveredBy("tests/isolation/stripe.isolation.test.ts"),
    ...notAllowed("GET", "PUT", "PATCH", "DELETE"),
  },
};
