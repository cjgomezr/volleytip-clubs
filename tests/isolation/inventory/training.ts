import {
  coveredBy,
  type DomainRoutes,
  notAllowed,
} from "../../support/isolation-inventory";

const coveredManage = coveredBy(
  "tests/isolation/training-manage.isolation.test.ts",
);
const coveredMember = coveredBy("tests/isolation/training.isolation.test.ts");

export const trainingRoutes: DomainRoutes<"training"> = {
  "training/manage/cycles": {
    GET: coveredManage,
    POST: coveredManage,
    ...notAllowed("PUT", "PATCH", "DELETE"),
  },
  "training/manage/cycles/[cycleId]": {
    GET: coveredManage,
    PATCH: coveredManage,
    DELETE: coveredManage,
    ...notAllowed("POST", "PUT"),
  },
  "training/manage/cycles/[cycleId]/activate": {
    POST: coveredManage,
    ...notAllowed("GET", "PUT", "PATCH", "DELETE"),
  },
  "training/manage/cycles/[cycleId]/archive": {
    POST: coveredManage,
    ...notAllowed("GET", "PUT", "PATCH", "DELETE"),
  },
  "training/manage/cycles/[cycleId]/copy-week-one": {
    POST: coveredManage,
    ...notAllowed("GET", "PUT", "PATCH", "DELETE"),
  },
  "training/manage/cycles/[cycleId]/days": {
    PUT: coveredManage,
    ...notAllowed("GET", "POST", "PATCH", "DELETE"),
  },
  "training/manage/cycles/[cycleId]/duplicate": {
    POST: coveredManage,
    ...notAllowed("GET", "PUT", "PATCH", "DELETE"),
  },
  "training/manage/cycles/[cycleId]/weeks": {
    PUT: coveredManage,
    ...notAllowed("GET", "POST", "PATCH", "DELETE"),
  },
  "training/manage/cycles/[cycleId]/weeks/[weekNo]/clear": {
    POST: coveredManage,
    ...notAllowed("GET", "PUT", "PATCH", "DELETE"),
  },
  "training/manage/exercises": {
    GET: coveredManage,
    POST: coveredManage,
    ...notAllowed("PUT", "PATCH", "DELETE"),
  },
  "training/manage/exercises/[exerciseId]": {
    PATCH: coveredManage,
    DELETE: coveredManage,
    ...notAllowed("GET", "POST", "PUT"),
  },
  "training/manage/exercises/[exerciseId]/last-dose": {
    GET: coveredManage,
    ...notAllowed("POST", "PUT", "PATCH", "DELETE"),
  },
  "training/manage/marks": {
    GET: coveredManage,
    POST: coveredManage,
    ...notAllowed("PUT", "PATCH", "DELETE"),
  },
  "training/manage/marks/[markId]": {
    PATCH: coveredManage,
    DELETE: coveredManage,
    ...notAllowed("GET", "POST", "PUT"),
  },
  "training/manage/routines": {
    GET: coveredManage,
    POST: coveredManage,
    ...notAllowed("PUT", "PATCH", "DELETE"),
  },
  "training/manage/routines/[routineId]": {
    PATCH: coveredManage,
    DELETE: coveredManage,
    ...notAllowed("GET", "POST", "PUT"),
  },
  "training/manage/routines/[routineId]/items": {
    GET: coveredManage,
    PUT: coveredManage,
    ...notAllowed("POST", "PATCH", "DELETE"),
  },
  "training/marks/[markId]/me": {
    PUT: coveredMember,
    DELETE: coveredMember,
    ...notAllowed("GET", "POST", "PATCH"),
  },
  "training/marks/me": {
    GET: coveredMember,
    ...notAllowed("POST", "PUT", "PATCH", "DELETE"),
  },
  "training/plan": {
    GET: coveredMember,
    ...notAllowed("POST", "PUT", "PATCH", "DELETE"),
  },
};
