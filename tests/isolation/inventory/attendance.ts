import {
  type DomainRoutes,
  notAllowed,
  pending,
} from "../../support/isolation-inventory";

export const attendanceRoutes: DomainRoutes<"attendance"> = {
  "attendance/[eventId]": {
    GET: pending(13),
    PUT: pending(13),
    ...notAllowed("POST", "PATCH", "DELETE"),
  },
  "attendance/club-rate": {
    GET: pending(13),
    ...notAllowed("POST", "PUT", "PATCH", "DELETE"),
  },
  "attendance/sessions": {
    GET: pending(13),
    ...notAllowed("POST", "PUT", "PATCH", "DELETE"),
  },
};
