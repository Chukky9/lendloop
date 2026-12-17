/* eslint-disable */
  /**
   * Generated `api` utility.
   *
   * THIS CODE IS AUTOMATICALLY GENERATED.
   *
   * To regenerate, run `npx convex dev`.
   * @module
   */
  
import type { ApiFromModules, FilterApi, FunctionReference } from "convex/server";
import { anyApi } from "convex/server";
import type * as admin from "../admin.js";
import type * as automation from "../automation.js";
import type * as borrowRequests from "../borrowRequests.js";
import type * as http from "../http.js";
import type * as integrations_dispatch from "../integrations/dispatch.js";
import type * as integrations_events from "../integrations/events.js";
import type * as integrations_httpEventStatus from "../integrations/httpEventStatus.js";
import type * as integrations_httpOverdue from "../integrations/httpOverdue.js";
import type * as integrations_httpReminders from "../integrations/httpReminders.js";
import type * as integrations_overdue from "../integrations/overdue.js";
import type * as integrations_reminders from "../integrations/reminders.js";
import type * as loans from "../loans.js";
import type * as seed from "../seed.js";
import type * as tools from "../tools.js";
import type * as users from "../users.js";

const fullApi: ApiFromModules<{
  "admin": typeof admin,
"automation": typeof automation,
"borrowRequests": typeof borrowRequests,
"http": typeof http,
"integrations/dispatch": typeof integrations_dispatch,
"integrations/events": typeof integrations_events,
"integrations/httpEventStatus": typeof integrations_httpEventStatus,
"integrations/httpOverdue": typeof integrations_httpOverdue,
"integrations/httpReminders": typeof integrations_httpReminders,
"integrations/overdue": typeof integrations_overdue,
"integrations/reminders": typeof integrations_reminders,
"loans": typeof loans,
"seed": typeof seed,
"tools": typeof tools,
"users": typeof users,
}> = anyApi as any;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export const api: FilterApi<typeof fullApi, FunctionReference<any, "public">> = anyApi as any;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export const internal: FilterApi<typeof fullApi, FunctionReference<any, "internal">> = anyApi as any;
