import {
  coveredBy,
  type DomainRoutes,
  notAllowed,
} from "../../support/isolation-inventory";

const covered = coveredBy("tests/isolation/attendance.isolation.test.ts");

export const attendanceRoutes: DomainRoutes<"attendance"> = {
  "attendance/[eventId]": {
    GET: covered,
    PUT: covered,
    ...notAllowed("POST", "PATCH", "DELETE"),
  },
  "attendance/club-rate": {
    GET: covered,
    ...notAllowed("POST", "PUT", "PATCH", "DELETE"),
  },
  "attendance/sessions": {
    GET: covered,
    ...notAllowed("POST", "PUT", "PATCH", "DELETE"),
  },
};
