import type { IsolationInventory } from "../../support/isolation-inventory";
import { notFoundRoutes } from "./[...notFound]";
import { accountRoutes } from "./account";
import { attendanceRoutes } from "./attendance";
import { authRoutes } from "./auth";
import { clubRoutes } from "./club";
import { dashboardRoutes } from "./dashboard";
import { directoryRoutes } from "./directory";
import { evaluationsRoutes } from "./evaluations";
import { eventsRoutes } from "./events";
import { groupsRoutes } from "./groups";
import { healthRoutes } from "./health";
import { leviesRoutes } from "./levies";
import { membersRoutes } from "./members";
import { membershipRoutes } from "./membership";
import { newsRoutes } from "./news";
import { notificationsRoutes } from "./notifications";
import { roleRequestsRoutes } from "./role-requests";
import { searchRoutes } from "./search";
import { stripeRoutes } from "./stripe";
import { teamsRoutes } from "./teams";
import { trainingRoutes } from "./training";
import { databaseInventory } from "./database";

/** Todo lo declarado. Cada dominio de la API va en su archivo, con el nombre
 * de su carpeta, para que los tickets de cobertura no choquen en uno solo. */
export const isolationInventory: IsolationInventory = {
  ...databaseInventory,
  routes: {
    ...notFoundRoutes,
    ...accountRoutes,
    ...attendanceRoutes,
    ...authRoutes,
    ...clubRoutes,
    ...dashboardRoutes,
    ...directoryRoutes,
    ...evaluationsRoutes,
    ...eventsRoutes,
    ...groupsRoutes,
    ...healthRoutes,
    ...leviesRoutes,
    ...membersRoutes,
    ...membershipRoutes,
    ...newsRoutes,
    ...notificationsRoutes,
    ...roleRequestsRoutes,
    ...searchRoutes,
    ...stripeRoutes,
    ...teamsRoutes,
    ...trainingRoutes,
  },
};
