import {
  type DomainRoutes,
  notAllowed,
  pending,
} from "../../support/isolation-inventory";

export const directoryRoutes: DomainRoutes<"directory"> = {
  directory: {
    GET: pending(12),
    ...notAllowed("POST", "PUT", "PATCH", "DELETE"),
  },
  "directory/[id]/photo": {
    GET: pending(12),
    ...notAllowed("POST", "PUT", "PATCH", "DELETE"),
  },
  "directory/emails": {
    GET: pending(12),
    POST: pending(12),
    ...notAllowed("PUT", "PATCH", "DELETE"),
  },
  "directory/export": {
    GET: pending(12),
    ...notAllowed("POST", "PUT", "PATCH", "DELETE"),
  },
};
