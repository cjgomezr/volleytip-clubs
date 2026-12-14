import {
  coveredBy,
  type DomainRoutes,
  notAllowed,
} from "../../support/isolation-inventory";

const covered = coveredBy("tests/isolation/members.isolation.test.ts");

export const membersRoutes: DomainRoutes<"members"> = {
  members: {
    GET: covered,
    POST: covered,
    ...notAllowed("PUT", "PATCH", "DELETE"),
  },
  "members/[id]/invitation": {
    POST: covered,
    ...notAllowed("GET", "PUT", "PATCH", "DELETE"),
  },
  "members/[id]/membership-waiver": {
    POST: covered,
    DELETE: covered,
    ...notAllowed("GET", "PUT", "PATCH"),
  },
  "members/[id]/record": {
    GET: covered,
    PATCH: covered,
    ...notAllowed("POST", "PUT", "DELETE"),
  },
  "members/[id]/record/auf-verification": {
    POST: covered,
    ...notAllowed("GET", "PUT", "PATCH", "DELETE"),
  },
  "members/[id]/role": {
    PATCH: covered,
    ...notAllowed("GET", "POST", "PUT", "DELETE"),
  },
  "members/[id]/status": {
    PATCH: covered,
    ...notAllowed("GET", "POST", "PUT", "DELETE"),
  },
  "members/roles": {
    POST: covered,
    ...notAllowed("GET", "PUT", "PATCH", "DELETE"),
  },
};
