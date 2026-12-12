import {
  type DomainRoutes,
  exempt,
  notAllowed,
} from "../../support/isolation-inventory";

export const healthRoutes: DomainRoutes<"health"> = {
  health: {
    GET: exempt("No devuelve datos de club, sólo el estado del servicio"),
    ...notAllowed("POST", "PUT", "PATCH", "DELETE"),
  },
};
