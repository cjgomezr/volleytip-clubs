import {
  type DomainRoutes,
  notAllowed,
  pending,
} from "../../support/isolation-inventory";

export const notificationsRoutes: DomainRoutes<"notifications"> = {
  notifications: {
    GET: pending(12),
    ...notAllowed("POST", "PUT", "PATCH", "DELETE"),
  },
  "notifications/[id]/read": {
    POST: pending(12),
    ...notAllowed("GET", "PUT", "PATCH", "DELETE"),
  },
  "notifications/read-all": {
    POST: pending(12),
    ...notAllowed("GET", "PUT", "PATCH", "DELETE"),
  },
  "notifications/unread-count": {
    GET: pending(12),
    ...notAllowed("POST", "PUT", "PATCH", "DELETE"),
  },
};
