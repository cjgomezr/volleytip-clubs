import {
  type DomainRoutes,
  notAllowed,
  pending,
} from "../../support/isolation-inventory";

export const searchRoutes: DomainRoutes<"search"> = {
  search: { GET: pending(12), ...notAllowed("POST", "PUT", "PATCH", "DELETE") },
};
