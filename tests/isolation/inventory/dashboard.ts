import {
  coveredBy,
  type DomainRoutes,
  notAllowed,
} from "../../support/isolation-inventory";

const covered = coveredBy("tests/isolation/dashboard.isolation.test.ts");

export const dashboardRoutes: DomainRoutes<"dashboard"> = {
  dashboard: {
    GET: covered,
    ...notAllowed("POST", "PUT", "PATCH", "DELETE"),
  },
};
