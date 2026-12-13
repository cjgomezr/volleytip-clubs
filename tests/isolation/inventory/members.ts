import {
  type DomainRoutes,
  notAllowed,
  pending,
} from "../../support/isolation-inventory";

export const membersRoutes: DomainRoutes<"members"> = {
  members: {
    GET: pending(11),
    POST: pending(11),
    ...notAllowed("PUT", "PATCH", "DELETE"),
  },
  "members/[id]/invitation": {
    POST: pending(11),
    ...notAllowed("GET", "PUT", "PATCH", "DELETE"),
  },
  "members/[id]/membership-waiver": {
    POST: pending(11),
    DELETE: pending(11),
    ...notAllowed("GET", "PUT", "PATCH"),
  },
  "members/[id]/record": {
    GET: pending(11),
    PATCH: pending(11),
    ...notAllowed("POST", "PUT", "DELETE"),
  },
  "members/[id]/record/auf-verification": {
    POST: pending(11),
    ...notAllowed("GET", "PUT", "PATCH", "DELETE"),
  },
  "members/[id]/role": {
    PATCH: pending(11),
    ...notAllowed("GET", "POST", "PUT", "DELETE"),
  },
  "members/[id]/status": {
    PATCH: pending(11),
    ...notAllowed("GET", "POST", "PUT", "DELETE"),
  },
  "members/roles": {
    POST: pending(11),
    ...notAllowed("GET", "PUT", "PATCH", "DELETE"),
  },
};
