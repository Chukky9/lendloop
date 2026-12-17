import { httpRouter } from "convex/server";
import { INTEGRATION } from "../shared/constants";
import { getOverdueLoans } from "./integrations/httpOverdue";
import { postReminder } from "./integrations/httpReminders";
import { postEventStatus } from "./integrations/httpEventStatus";

/**
 * HTTP routes served at https://<deployment>.convex.site (docs/PLAN.md §13).
 * Every route verifies the HMAC signature before doing any work.
 */
const http = httpRouter();

http.route({ path: INTEGRATION.paths.overdueLoans, method: "GET", handler: getOverdueLoans });
http.route({ path: INTEGRATION.paths.reminders, method: "POST", handler: postReminder });
http.route({ path: INTEGRATION.paths.eventStatus, method: "POST", handler: postEventStatus });

export default http;
