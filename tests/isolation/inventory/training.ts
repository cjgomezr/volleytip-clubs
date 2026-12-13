import {
  type DomainRoutes,
  notAllowed,
  pending,
} from "../../support/isolation-inventory";

export const trainingRoutes: DomainRoutes<"training"> = {
  "training/manage/cycles": {
    GET: pending(15),
    POST: pending(15),
    ...notAllowed("PUT", "PATCH", "DELETE"),
  },
  "training/manage/cycles/[cycleId]": {
    GET: pending(15),
    PATCH: pending(15),
    DELETE: pending(15),
    ...notAllowed("POST", "PUT"),
  },
  "training/manage/cycles/[cycleId]/activate": {
    POST: pending(15),
    ...notAllowed("GET", "PUT", "PATCH", "DELETE"),
  },
  "training/manage/cycles/[cycleId]/archive": {
    POST: pending(15),
    ...notAllowed("GET", "PUT", "PATCH", "DELETE"),
  },
  "training/manage/cycles/[cycleId]/copy-week-one": {
    POST: pending(15),
    ...notAllowed("GET", "PUT", "PATCH", "DELETE"),
  },
  "training/manage/cycles/[cycleId]/days": {
    PUT: pending(15),
    ...notAllowed("GET", "POST", "PATCH", "DELETE"),
  },
  "training/manage/cycles/[cycleId]/duplicate": {
    POST: pending(15),
    ...notAllowed("GET", "PUT", "PATCH", "DELETE"),
  },
  "training/manage/cycles/[cycleId]/weeks": {
    PUT: pending(15),
    ...notAllowed("GET", "POST", "PATCH", "DELETE"),
  },
  "training/manage/cycles/[cycleId]/weeks/[weekNo]/clear": {
    POST: pending(15),
    ...notAllowed("GET", "PUT", "PATCH", "DELETE"),
  },
  "training/manage/exercises": {
    GET: pending(15),
    POST: pending(15),
    ...notAllowed("PUT", "PATCH", "DELETE"),
  },
  "training/manage/exercises/[exerciseId]": {
    PATCH: pending(15),
    DELETE: pending(15),
    ...notAllowed("GET", "POST", "PUT"),
  },
  "training/manage/exercises/[exerciseId]/last-dose": {
    GET: pending(15),
    ...notAllowed("POST", "PUT", "PATCH", "DELETE"),
  },
  "training/manage/marks": {
    GET: pending(15),
    POST: pending(15),
    ...notAllowed("PUT", "PATCH", "DELETE"),
  },
  "training/manage/marks/[markId]": {
    PATCH: pending(15),
    DELETE: pending(15),
    ...notAllowed("GET", "POST", "PUT"),
  },
  "training/manage/routines": {
    GET: pending(15),
    POST: pending(15),
    ...notAllowed("PUT", "PATCH", "DELETE"),
  },
  "training/manage/routines/[routineId]": {
    PATCH: pending(15),
    DELETE: pending(15),
    ...notAllowed("GET", "POST", "PUT"),
  },
  "training/manage/routines/[routineId]/items": {
    GET: pending(15),
    PUT: pending(15),
    ...notAllowed("POST", "PATCH", "DELETE"),
  },
  "training/marks/[markId]/me": {
    PUT: pending(15),
    DELETE: pending(15),
    ...notAllowed("GET", "POST", "PATCH"),
  },
  "training/marks/me": {
    GET: pending(15),
    ...notAllowed("POST", "PUT", "PATCH", "DELETE"),
  },
  "training/plan": {
    GET: pending(15),
    ...notAllowed("POST", "PUT", "PATCH", "DELETE"),
  },
};
