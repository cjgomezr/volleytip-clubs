import {
  coveredBy,
  type DomainRoutes,
  notAllowed,
} from "../../support/isolation-inventory";

const covered = coveredBy("tests/isolation/directory.isolation.test.ts");

export const directoryRoutes: DomainRoutes<"directory"> = {
  directory: {
    GET: covered,
    ...notAllowed("POST", "PUT", "PATCH", "DELETE"),
  },
  "directory/[id]/photo": {
    GET: covered,
    ...notAllowed("POST", "PUT", "PATCH", "DELETE"),
  },
  "directory/emails": {
    GET: covered,
    POST: covered,
    ...notAllowed("PUT", "PATCH", "DELETE"),
  },
  "directory/export": {
    GET: covered,
    ...notAllowed("POST", "PUT", "PATCH", "DELETE"),
  },
};
