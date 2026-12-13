import {
  type DomainRoutes,
  notAllowed,
  pending,
} from "../../support/isolation-inventory";

export const dashboardRoutes: DomainRoutes<"dashboard"> = {
  dashboard: {
    GET: pending(12),
    ...notAllowed("POST", "PUT", "PATCH", "DELETE"),
  },
};
