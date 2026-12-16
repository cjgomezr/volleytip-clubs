import {
  coveredBy,
  type DomainRoutes,
  notAllowed,
} from "../../support/isolation-inventory";

const agenda = coveredBy("tests/isolation/events.isolation.test.ts");
const management = coveredBy("tests/isolation/events-manage.isolation.test.ts");

export const eventsRoutes: DomainRoutes<"events"> = {
  events: { GET: agenda, ...notAllowed("POST", "PUT", "PATCH", "DELETE") },
  "events/[id]": {
    GET: agenda,
    ...notAllowed("POST", "PUT", "PATCH", "DELETE"),
  },
  "events/[id]/rsvp": {
    PUT: agenda,
    ...notAllowed("GET", "POST", "PATCH", "DELETE"),
  },
  "events/[id]/team": {
    GET: agenda,
    ...notAllowed("POST", "PUT", "PATCH", "DELETE"),
  },
  "events/[id]/video": {
    PUT: agenda,
    DELETE: agenda,
    ...notAllowed("GET", "POST", "PATCH"),
  },
  "events/manage": {
    POST: management,
    ...notAllowed("GET", "PUT", "PATCH", "DELETE"),
  },
  "events/manage/[id]": {
    PATCH: management,
    ...notAllowed("GET", "POST", "PUT", "DELETE"),
  },
  "events/manage/[id]/cancellation": {
    POST: management,
    ...notAllowed("GET", "PUT", "PATCH", "DELETE"),
  },
  "events/manage/places": {
    GET: management,
    ...notAllowed("POST", "PUT", "PATCH", "DELETE"),
  },
  "events/manage/series/[id]": {
    PATCH: management,
    ...notAllowed("GET", "POST", "PUT", "DELETE"),
  },
  "events/manage/series/[id]/cancellation": {
    POST: management,
    ...notAllowed("GET", "PUT", "PATCH", "DELETE"),
  },
  "events/manage/uploads": {
    POST: management,
    ...notAllowed("GET", "PUT", "PATCH", "DELETE"),
  },
};
