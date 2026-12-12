import {
  type DomainRoutes,
  notAllowed,
  pending,
} from "../../support/isolation-inventory";

export const eventsRoutes: DomainRoutes<"events"> = {
  events: { GET: pending(13), ...notAllowed("POST", "PUT", "PATCH", "DELETE") },
  "events/[id]": {
    GET: pending(13),
    ...notAllowed("POST", "PUT", "PATCH", "DELETE"),
  },
  "events/[id]/rsvp": {
    PUT: pending(13),
    ...notAllowed("GET", "POST", "PATCH", "DELETE"),
  },
  "events/[id]/team": {
    GET: pending(13),
    ...notAllowed("POST", "PUT", "PATCH", "DELETE"),
  },
  "events/[id]/video": {
    PUT: pending(13),
    DELETE: pending(13),
    ...notAllowed("GET", "POST", "PATCH"),
  },
  "events/manage": {
    POST: pending(13),
    ...notAllowed("GET", "PUT", "PATCH", "DELETE"),
  },
  "events/manage/[id]": {
    PATCH: pending(13),
    ...notAllowed("GET", "POST", "PUT", "DELETE"),
  },
  "events/manage/[id]/cancellation": {
    POST: pending(13),
    ...notAllowed("GET", "PUT", "PATCH", "DELETE"),
  },
  "events/manage/places": {
    GET: pending(13),
    ...notAllowed("POST", "PUT", "PATCH", "DELETE"),
  },
  "events/manage/series/[id]": {
    PATCH: pending(13),
    ...notAllowed("GET", "POST", "PUT", "DELETE"),
  },
  "events/manage/series/[id]/cancellation": {
    POST: pending(13),
    ...notAllowed("GET", "PUT", "PATCH", "DELETE"),
  },
  "events/manage/uploads": {
    POST: pending(13),
    ...notAllowed("GET", "PUT", "PATCH", "DELETE"),
  },
};
