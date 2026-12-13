import {
  coveredBy,
  type DomainRoutes,
  notAllowed,
} from "../../support/isolation-inventory";

const covered = coveredBy("tests/isolation/notifications.isolation.test.ts");

export const notificationsRoutes: DomainRoutes<"notifications"> = {
  notifications: {
    GET: covered,
    ...notAllowed("POST", "PUT", "PATCH", "DELETE"),
  },
  "notifications/[id]/read": {
    POST: covered,
    ...notAllowed("GET", "PUT", "PATCH", "DELETE"),
  },
  "notifications/read-all": {
    POST: covered,
    ...notAllowed("GET", "PUT", "PATCH", "DELETE"),
  },
  "notifications/unread-count": {
    GET: covered,
    ...notAllowed("POST", "PUT", "PATCH", "DELETE"),
  },
};
