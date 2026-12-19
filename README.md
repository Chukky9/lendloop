# LendLoop

Borrow what you need. Lend what you don't.

LendLoop is a small tool-lending board for neighbours. Signed-in members list tools they own, other members ask to borrow them for a date range, and the owner approves or declines. Admins can see every loan, remove any listing and mark reliable lenders as Trusted Lenders. Every state change writes an audit row. Notification and reminder delivery is designed around n8n; the Convex side of that integration (signed HTTP endpoints, an outbox, signed delivery and an automation activity log) is built, and the n8n workflows are defined in the repository but not yet imported into n8n Cloud (see [n8n workflows](#n8n-workflows)).

## Contents

1. [Features](#features)
2. [Tech stack](#tech-stack)
3. [Architecture](#architecture)
4. [Getting started](#getting-started)
5. [Environment variables](#environment-variables)
6. [Seed data and admin bootstrap](#seed-data-and-admin-bootstrap)
7. [Roles and permissions](#roles-and-permissions)
8. [Business rules](#business-rules)
9. [n8n workflows](#n8n-workflows)
10. [Integration security: HMAC scheme](#integration-security-hmac-scheme)
11. [Security and data minimization](#security-and-data-minimization)
12. [Audit log and logging](#audit-log-and-logging)
13. [Testing](#testing)
14. [Production readiness](#production-readiness)
15. [Project structure](#project-structure)
16. [Known limitations](#known-limitations)

## Features

**Public page (`/`)**
- App name, tagline and a read-only grid of tools that are available (listed and not on loan), showing name and category only.
- "Sign in to lend or borrow" for signed-out visitors; "Go to dashboard" once signed in.

**Members (`/dashboard`)**
- All tools with an availability badge (Available / On loan), a category filter and "Request to borrow".
- My listings: list a tool (name, category, condition, description), edit it, delete it.
- My requests: status of each request, cancel while pending, mark a loan returned, link to the loan.
- Incoming requests: approve or decline requests on my tools, with an optional decline reason; my tools currently out on loan with "Mark returned".
- Loan detail: parties, dates, status, overdue flag, and the automation activity timeline.

**Admins (`/admin`)**
- All loans with status, overdue flag, parties and dates.
- All listings, with "Remove" and an optional reason.
- Users, with role and a Trusted Lender switch.

**Automation**
- Each request or loan transition writes an outbox event, which is signed and delivered to the n8n Cloud webhook.
- Signed HTTP endpoints let n8n read overdue loans, record reminders and report delivery status.
- The loan detail page shows the automation activity recorded for that loan.

## Tech stack

| Package | Version |
|---|---|
| Next.js (App Router) | 16.5.2 |
| React / React DOM | 19.3.1 |
| @clerk/nextjs | 7.15.1 |
| Convex | 1.52.0 |
| Tailwind CSS | 4.3.5 |
| shadcn/ui (CLI) | 4.24.1 |
| sonner | 2.0.8 |
| date-fns | 4.4.0 |
| TypeScript | 5.9.3 |
| ESLint / eslint-config-next | 9.39.5 / 16.5.2 |
| Vitest | 4.1.12 |
| convex-test | 0.0.76 |

All versions are pinned exactly. Requires Node.js 20.9 or newer.

## Architecture

```mermaid
flowchart LR
  subgraph Browser
    UI[Next.js App Router UI]
  end
  subgraph Clerk
    CL[Clerk<br/>sign-in, sessions, JWT aud=convex]
  end
  subgraph Convex["Convex deployment"]
    Q[Queries and mutations<br/>authorization enforced here]
    DB[(users, tools, borrowRequests,<br/>loans, integrationEvents,<br/>automationLogs, auditLogs)]
    SCH[Scheduler]
    ACT[dispatch action<br/>signed POST to n8n]
    HTTP[HTTP actions in convex/http.ts<br/>HMAC verified]
  end
  N8N[n8n Cloud<br/>workflows]

  UI -- session --> CL
  UI -- queries/mutations with JWT --> Q
  Q --> DB
  Q -- outbox row + runAfter --> SCH --> ACT
  ACT -- signed webhook --> N8N
  N8N -- signed requests --> HTTP
  HTTP --> DB
```

- The Next.js app renders the UI. `ClerkProvider` wraps `ConvexProviderWithClerk`, so every Convex call carries the Clerk token.
- Convex is the backend and the security boundary. Every query and mutation checks the caller (`convex/lib/authz.ts`) and reads through indexes. `proxy.ts` runs Clerk's middleware but does no authorization.
- `EnsureUser` calls `users.ensureCurrent` once Convex auth is ready, which creates or syncs the caller's `users` row.
- **Request lifecycle:** a borrower creates a request → the lender approves it → a loan is created → either party marks it returned. On each transition the mutation writes an `integrationEvents` outbox row and schedules `internal.integrations.dispatch.dispatchEvent` in the same transaction. The dispatch action signs the payload and POSTs it to `${N8N_WEBHOOK_BASE_URL}${N8N_REQUEST_EVENTS_PATH}`, then records the result (see [n8n workflows](#n8n-workflows)).
- HTTP actions on `https://<deployment>.convex.site` accept HMAC-signed calls from the automation side and write to `automationLogs`, `loans` and `integrationEvents`.

## Getting started

Prerequisites: Node.js 20.9+, npm, a Convex account and a Clerk account.

```bash
npm install
cp .env.example .env.local
```

**1. Convex**

```bash
npx convex dev
```

This creates or links a dev deployment, writes `CONVEX_DEPLOYMENT` and `NEXT_PUBLIC_CONVEX_URL` to `.env.local`, and keeps `convex/_generated` in sync. Keep it running while developing.

**2. Clerk**

1. Create a Clerk application.
2. Activate the **Convex integration** in the Clerk dashboard. If you set it up by hand instead, create a JWT template named `convex`. Either way the session token carries the audience `convex`, which `convex/auth.config.ts` checks (`applicationID: "convex"`).
3. Copy the Clerk **Frontend API URL** (for example `https://your-app.clerk.accounts.dev`).
4. Copy the publishable key and secret key into `.env.local`.

**3. Convex environment variables**

```bash
npx convex env set CLERK_JWT_ISSUER_DOMAIN https://your-app.clerk.accounts.dev
npx convex env set ADMIN_BOOTSTRAP_CLERK_USER_ID user_xxx   # optional, see admin bootstrap
npx convex env set LENDLOOP_N8N_TO_CONVEX_SECRET "$(openssl rand -hex 32)"   # optional, needed to call the integration endpoints
```

**4. Run the app**

```bash
npm run dev
```

Open http://localhost:3000.

## Environment variables

Next.js (`.env.local`, see `.env.example`):

| Variable | Secret | Purpose |
|---|---|---|
| `NEXT_PUBLIC_CONVEX_URL` | no | Convex client URL (`https://<deployment>.convex.cloud`). |
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` | no | Clerk publishable key. |
| `CLERK_SECRET_KEY` | yes | Clerk secret key, used by the server. |
| `NEXT_PUBLIC_CLERK_SIGN_IN_URL` | no | Optional. Sign-in route (`/sign-in`). |
| `NEXT_PUBLIC_CLERK_SIGN_UP_URL` | no | Optional. Sign-up route (`/sign-up`). |

Convex deployment (see `.env.convex.example`):

| Variable | Secret | Purpose |
|---|---|---|
| `CLERK_JWT_ISSUER_DOMAIN` | no | Clerk Frontend API URL, read by `convex/auth.config.ts`. |
| `ADMIN_BOOTSTRAP_CLERK_USER_ID` | no | Clerk user id promoted to admin on `users.ensureCurrent`. |
| `LENDLOOP_N8N_TO_CONVEX_SECRET` | yes | Verifies signed calls to the `/integrations/*` endpoints. If unset, or equal to `LENDLOOP_CONVEX_TO_N8N_SECRET`, those endpoints return 503. |
| `LENDLOOP_CONVEX_TO_N8N_SECRET` | yes | Signs outbound webhooks to n8n. Must differ from `LENDLOOP_N8N_TO_CONVEX_SECRET`; otherwise outbound events are skipped. |
| `N8N_WEBHOOK_BASE_URL` | no | Public https base URL of the n8n Cloud instance (`https://<instance>.app.n8n.cloud`). If unset, outbound events are marked skipped. |
| `N8N_REQUEST_EVENTS_PATH` | no | Webhook path for request events. Defaults to `/webhook/lendloop-request-events`. |

Local shell only, for `scripts/sign-request.mjs`: `LENDLOOP_CONVEX_SITE_URL` (`https://<deployment>.convex.site`) and `LENDLOOP_N8N_TO_CONVEX_SECRET`.

## Seed data and admin bootstrap

Seed demo data (internal mutation, safe to run again: it does nothing if the seed users already exist):

```bash
npx convex run seed:run '{}'
```

This creates four demo users (Ada, Tunde, Bola and an admin), ten tools across the categories, pending, declined and approved requests, one active overdue loan, one returned loan, and automation log entries for the loan detail timeline. Demo users have fake Clerk ids and cannot sign in.

To give your own account data to act on, sign in once (so your user row exists), then pass your Clerk user id:

```bash
npx convex run seed:run '{"ownerClerkUserId":"user_xxx"}'
```

**Make an admin**, either way:

- Set `ADMIN_BOOTSTRAP_CLERK_USER_ID` to your Clerk user id. You become admin the next time `users.ensureCurrent` runs (on sign-in or page load).
- Or run, after the user has signed in once:

```bash
npx convex run seed:makeAdmin '{"clerkUserId":"user_xxx"}'
```

Both promotions write an audit row with a system actor. There is no public "make me admin" mutation.

## Roles and permissions

Roles are `user` and `admin`, stored on the `users` row. "Trusted Lender" is a separate flag set by admins; it is shown as a badge and grants no extra permissions.

| Actor | Action | Function |
|---|---|---|
| Anyone | See available tools (name and category) | `tools.listPublicAvailable` |
| Signed in | Create/sync own user row, read own profile | `users.ensureCurrent`, `users.me` |
| Signed in | Browse listed tools, filter by category | `tools.listForMembers` |
| Signed in | List a tool | `tools.create` |
| Owner | Edit or delete own listing, see own listings | `tools.update`, `tools.remove`, `tools.getForEdit`, `tools.listMine` |
| Borrower | Request a tool, cancel own pending request, see own requests | `borrowRequests.create`, `borrowRequests.cancel`, `borrowRequests.listMine` |
| Lender | See requests on own tools, approve or decline | `borrowRequests.listIncoming`, `borrowRequests.approve`, `borrowRequests.decline` |
| Lender or borrower | See own loans, mark a loan returned | `loans.listMine`, `loans.markReturned` |
| Lender, borrower or admin | See a loan and its automation activity | `loans.get`, `automation.listForLoan` |
| Admin | See all loans, listings, users and the audit log | `admin.listLoans`, `admin.listTools`, `admin.listUsers`, `admin.listAuditLogs` |
| Admin | Remove any listing, set Trusted Lender | `tools.adminRemove`, `users.adminSetTrustedLender` |
| Integration | Overdue loans, reminder write-back, event status | HTTP endpoints, HMAC only |

The UI hides controls a user cannot use, but that is only for convenience. Every rule is enforced in Convex.

## Business rules

- Tool name 2–80 characters, description up to 500, request message and reasons up to 300.
- A borrower cannot request their own tool.
- Dates: start date today (UTC) or later, end date on or after the start date, at most 30 days inclusive.
- A borrower can have at most one pending request per tool.
- **Requests can be created while a tool is on loan, but a request cannot be approved while the tool has an active loan** (approval fails with `CONFLICT`). Once the loan is returned, the request can be approved.
- Approval requires a pending request and a listed tool. It creates an active loan and auto-declines other pending requests for the same tool whose dates overlap.
- Only the lender of a request can approve or decline it. Only the borrower can cancel, and only while pending.
- Either the lender or the borrower can mark an active loan returned. Admins only view loans.
- Deleting (owner) or removing (admin) a listing is a soft delete: the tool's status becomes `removed`. It is refused while the tool has an active loan. Pending requests on the tool are auto-declined.
- Only the owner can edit a listing; admins cannot edit other people's listings.
- A loan is overdue when it is active and its due date is before today (UTC).
- Notification events are queued for: request created (to the lender), approved, declined and auto-declined (to the borrower), cancelled (to the lender), and loan returned (to the other party).

## n8n workflows

The workflows run on n8n Cloud, which provides a public https URL. Three workflow definitions are in `n8n/workflows/`:

| File | Trigger | What it does |
| --- | --- | --- |
| `request-notification.json` | Webhook `POST /webhook/lendloop-request-events` | Checks the signature and timestamp of the event Convex sends, answers 401 if invalid, and answers 200 `{ ok: true, duplicate: true }` if the idempotency key was already handled. Otherwise it logs a mock notification built from the recipient display name, tool name, event type and dates, reports `sent` to `POST /integrations/events/status`, and answers 200 `{ ok: true }`. |
| `overdue-reminders.json` | Schedule, daily at 08:00 (Africa/Lagos) | Calls `GET /integrations/loans/overdue`, logs a mock reminder for each loan, and writes each reminder back with `POST /integrations/reminders`. Write-backs that still fail after retries are collected, and the run ends with Stop and Error so the error workflow runs. |
| `error-handler.json` | Error Trigger | Sends a short failure summary (workflow name, execution id, last node, error message cut to 200 characters) to `POST /integrations/events/status` with `kind: "error_report"`. |

How signing works in the workflows:

- A Code node builds the canonical string from §14. It never sees a secret.
- A Crypto node (version 2; HMAC, SHA256, hex) signs or recomputes it. The secret comes from an n8n Crypto credential: "LendLoop Convex→n8n HMAC" holds `LENDLOOP_CONVEX_TO_N8N_SECRET` and verifies incoming Convex webhooks; "LendLoop n8n→Convex HMAC" holds `LENDLOOP_N8N_TO_CONVEX_SECRET` and signs calls to Convex.
- The JSON files reference the credentials by name only. They contain no credential ids, secrets or instance URLs. The Convex site URL is the placeholder `https://your-deployment.convex.site` in a Config node and must be replaced after import.
- Calls from n8n to Convex send the exact JSON body that was signed and time out after 10 seconds. Each has Retry On Fail on with Max Tries 3, so a call is tried at most 3 times, counting the first try. The wait between tries is 2000 ms for the status callback and the reminder write-back, and 5000 ms for the overdue fetch and the error report.
- These retries cover network errors, timeouts and non-2xx responses. The reminder write-back does not use "never error", so a 4xx or 5xx is retried too. If it still fails after the third try, it goes to the node's error output, which feeds "Collect results" together with the success output. If any write-back failed, the run ends with Stop and Error, which starts the error workflow.

These files were written by hand in D2, because there was no instance access to export from. For D3 they were normalised and scrubbed the way a real export would be: the empty `pinData` object was removed, and the files were checked for secrets, ids and instance data. They were not exported from n8n Cloud. `tests/n8nWorkflows.test.ts` checks their structure and signing, and `npm run check:n8n` (`scripts/check-n8n-exports.mjs`) fails if an export contains a secret, a credential id, a workflow, webhook or version id, a URL other than the placeholder, pinned data, static data or other identifying data.

### n8n Cloud setup

The n8n Cloud trial has no API access, so everything is done in the n8n UI.

1. **Import.** In n8n, create a workflow and use **Import from File** to import `n8n/workflows/error-handler.json` first, then `request-notification.json` and `overdue-reminders.json`. Check that the names are "LendLoop – Error handler", "LendLoop – Request notification" and "LendLoop – Overdue reminders", and that each workflow's settings use the timezone Africa/Lagos.
2. **Credentials.** Create two credentials of type **Crypto** and fill in the **Hmac Secret** field of each. The Crypto nodes are version 2, which reads the secret from this credential. Version 1 kept the secret as a node field and could not use credentials.
   - "LendLoop Convex→n8n HMAC": the **Hmac Secret** is the value of `LENDLOOP_CONVEX_TO_N8N_SECRET` on the Convex deployment.
   - "LendLoop n8n→Convex HMAC": the **Hmac Secret** is the value of `LENDLOOP_N8N_TO_CONVEX_SECRET` on the Convex deployment.

   Open each of the 5 Crypto nodes and select the credential with the matching name. If a node shows no credential selector, check that it is version 2. "HMAC (Convex to n8n)" uses "LendLoop Convex→n8n HMAC". All other Crypto nodes use "LendLoop n8n→Convex HMAC".
3. **Convex URL.** Replace `https://your-deployment.convex.site` with your deployment's `.convex.site` URL. It is in the Config node of the request notification and overdue reminders workflows, and in "Summarize failure" in the error handler.
4. **Error workflow.** In "LendLoop – Request notification" and "LendLoop – Overdue reminders", open **Settings** and set **Error workflow** to "LendLoop – Error handler".
5. **Activate.** Publish (activate) the error handler first, then the other two. The production webhook URL of the request notification workflow is `<n8n base URL>/webhook/lendloop-request-events`.
6. **Environment variables on the Convex side.** Set them on the Convex deployment (see `.env.convex.example`):
   - `LENDLOOP_N8N_TO_CONVEX_SECRET` and `LENDLOOP_CONVEX_TO_N8N_SECRET`: two different random values, for example from `openssl rand -hex 32`.
   - `N8N_WEBHOOK_BASE_URL`: the public https base URL of the n8n instance.
   - `N8N_REQUEST_EVENTS_PATH`: optional, defaults to `/webhook/lendloop-request-events`.

   n8n Cloud manages its own environment, and the workflows do not read `$env`. The n8n side is configured with the credentials and the Config values above.

### End-to-end checks

Checked offline (these run in `npm run test` and `npm run check:n8n`):

- The three exports parse, have a sound structure, and contain no secrets, credential ids, workflow ids or instance URLs. All 5 Crypto nodes are version 2 and reference their credential by name only.
- The n8n signing recipe matches `convex/lib/hmac.ts` in both directions: a Convex-signed webhook passes the workflow's signature check, and every request n8n signs is accepted by `verifyRequest` with the expected idempotency key.
- Tampered bodies, the wrong secret, stale timestamps and missing headers fail the workflow's signature check.
- Duplicate detection keeps the last 500 keys, and failed reminder write-backs are counted.
- The Convex side is covered by `tests/dispatch.test.ts` and `tests/http.test.ts`: signed delivery, retries, skipped events, idempotent write-backs and error reports.

The following checks need the live n8n Cloud instance and a Convex deployment. **They have not been run yet.**

- [ ] After setup, create a borrow request in the app. The n8n execution list shows a successful "LendLoop – Request notification" run with the mock notification in its log, and the event in `integrationEvents` is `delivered`.
- [ ] Send the same signed event again (same idempotency key). n8n answers `{ ok: true, duplicate: true }` and does not notify again.
- [ ] Send a webhook with a wrong signature, and one with a timestamp older than 300 s. Both get 401, and nothing is written to Convex.
- [ ] Approve, decline, cancel and return; each sends its own notification to the right recipient.
- [ ] Run "LendLoop – Overdue reminders" manually with an overdue loan. The log shows the mock reminder, `automationLogs` gets an `overdue_reminder` row, and running it again the same day does not add a second row.
- [ ] Replay a reminder write-back with `node scripts/sign-request.mjs POST /integrations/reminders ...` using the same loan and date; the second call is a duplicate.
- [ ] Force a failure: set the Config URL to a wrong Convex URL and run the overdue workflow. The write-backs fail after retries, the run fails, and the error workflow writes an `error_report` row to `automationLogs`.
- [ ] Stop n8n (or unpublish the webhook) and trigger an event. Convex retries on its schedule and ends with `failed`, with an automation log and audit row.
- [ ] Check that all 5 Crypto nodes are version 2 and show the expected credential.
- [ ] Export the workflows from n8n again, scrub them, and run `npm run check:n8n`.


What works now: every trigger point writes an `integrationEvents` row and schedules `internal.integrations.dispatch.dispatchEvent`. That action:

- Marks the event `skipped` if `N8N_WEBHOOK_BASE_URL` or `LENDLOOP_CONVEX_TO_N8N_SECRET` is unset, if the two HMAC secrets are equal, or if the base URL is not https.
- Otherwise signs the minimal payload (event, tool name, dates, recipient display name and role) with `LENDLOOP_CONVEX_TO_N8N_SECRET` and POSTs it to `${N8N_WEBHOOK_BASE_URL}${N8N_REQUEST_EVENTS_PATH}` with a 10 second timeout.
- Marks the event `delivered` on 2xx, and `failed` on 4xx other than 408 and 429.
- On 408, 429, 5xx, a timeout or a network error, retries after 30 s, 2 min, 10 min and 30 min, up to 5 attempts in total, then marks it `failed`.
- Writes an automation log and an audit row when the event reaches a final status, and never overwrites a status that n8n already reported.

Until the workflows are imported and published on n8n Cloud, deliveries will usually get a 404 (no published webhook), so events end up `failed`.

The remaining live steps are listed under [End-to-end checks](#end-to-end-checks).

## Integration security: HMAC scheme

The endpoints are served at `https://<deployment>.convex.site`:

| Method | Path | Purpose |
|---|---|---|
| GET | `/integrations/loans/overdue?limit=` | Active loans past their due date and not yet reminded today. `limit` 1–200, default 100. |
| POST | `/integrations/reminders` | Record a reminder result (`sent` or `failed`) for a loan and date. |
| POST | `/integrations/events/status` | Report delivery of an outbox event, or a workflow error report. |

**Algorithm:** HMAC-SHA256, lowercase hex, prefixed with `v1=`.

**Headers:**
- `X-LendLoop-Timestamp`: Unix time in seconds.
- `X-LendLoop-Idempotency-Key`: see below.
- `X-LendLoop-Signature`: `v1=<hex>`.

**Canonical string** (LF-separated):

```
v1
{METHOD}
{PATH_WITH_QUERY}
{TIMESTAMP}
{IDEMPOTENCY_KEY}
{RAW_BODY}
```

`RAW_BODY` is the exact request body, or the empty string for GET. The query string is part of the signed path.

**Checks, in order:** all three headers present, timestamp is an integer, timestamp within ±300 seconds of now, then the signature compared in constant time against the raw body. Any failure returns `401 { "error": "unauthorized" }` and logs a structured warning with a reason code, never the secret or signature.

**Separate secrets per direction:** `LENDLOOP_N8N_TO_CONVEX_SECRET` verifies inbound calls; `LENDLOOP_CONVEX_TO_N8N_SECRET` signs outbound webhooks.

**Idempotency keys** (built in `convex/lib/idempotency.ts`):
- Reminder: `reminder:{loanId}:{YYYY-MM-DD}`. A repeat returns `{ "duplicate": true }`. One exception: if the stored reminder is `failed` and a later call with the same key reports `sent` while the loan is still active, the existing row is upgraded once to `sent` and counted.
- Event status: `status:{eventId}:{status}`.
- Error report: `run:{encodeURIComponent(workflow)}:{encodeURIComponent(executionId)}`. The parts are percent-encoded because header values must be ASCII.
- A status report that would move an event out of a final state returns `200 { "ignored": true }` and writes nothing. A report of the status the event already has returns `200 { "duplicate": true }` and writes nothing.

**Manual testing with `scripts/sign-request.mjs`**

The script reads the secret and site URL from your shell and prints a signed `curl` command:

```bash
export LENDLOOP_N8N_TO_CONVEX_SECRET=...        # same value as on the Convex deployment
export LENDLOOP_CONVEX_SITE_URL=https://your-deployment.convex.site

node scripts/sign-request.mjs GET /integrations/loans/overdue
node scripts/sign-request.mjs GET "/integrations/loans/overdue?limit=50"

node scripts/sign-request.mjs POST /integrations/reminders \
  '{"loanId":"<loanId>","reminderDate":"2026-12-17","status":"sent"}' "reminder:<loanId>:2026-12-17"
```

The last argument is the idempotency key; it defaults to `manual:<uuid>`. Copy the printed command and run it. Sending the reminder twice returns `"duplicate": true` the second time. A signature is valid for 300 seconds.

## Security and data minimization

- Authorization lives in Convex functions. The proxy and UI gates are for navigation only.
- The public list returns only `_id`, `name` and `category`.
- Member and admin views show other users' display names and the trusted flag, never their email. Audit snapshots of users leave out `tokenIdentifier`.
- Owner ids always come from the caller's identity, never from arguments.
- Roles cannot be set through any public mutation.
- Errors are `ConvexError` values with a code; the UI maps them to fixed friendly messages by code and never shows server text or stack traces.
- Input is trimmed and length-checked on the server.
- Integration endpoints verify the signature before parsing the body, use separate secrets per direction and log no secrets, signatures or bodies.
- Secrets live only in untracked `.env.local` or the Convex deployment environment; the repo has placeholder templates.

## Audit log and logging

- `auditLogs` is append-only: `convex/lib/audit.ts` only inserts. No code updates or deletes audit rows.
- Every state-changing mutation writes an audit row with actor type (`user`, `system` or `integration`), actor user and role where applicable, action, entity type and id, before/after snapshots, an optional correlation id (for integration writes, the idempotency key) and a timestamp.
- Exceptions: `tools.update` and `users.adminSetTrustedLender` write nothing when the call changes nothing. Each seed run writes one `seed.completed` row.
- Admins can read the log with `admin.listAuditLogs`, optionally for one entity.
- Application logs are structured JSON lines (`{ level, event, ts, ...fields }`) through `convex/lib/logger.ts`. ESLint forbids `console` outside the logger.

## Testing

```bash
npm run typecheck
npm run lint
npm run test     # vitest + convex-test, no deployment needed
npm run build
npm run check:n8n  # scans n8n/workflows for secrets and identifying data
```

The tests cover users and roles, tools, borrow requests, loans, audit rows, outbound dispatch, the HMAC helper (checked against Node's `crypto`), the HTTP endpoints (valid, tampered, stale, future, missing headers, wrong secret, duplicate keys), the n8n workflow definitions, the n8n export checker (including failing fixtures) and UI helpers.

**Manual walkthrough** (needs Clerk and Convex credentials):
1. Signed out, `/` shows the name, tagline, available tools (name and category) and the sign-in button.
2. Sign in as user A and open the dashboard; a user row is created.
3. A lists a tool; it appears in My listings and on the dashboard.
4. Sign in as user B in another browser profile and request A's tool; it appears in B's My requests and A's Incoming requests.
5. A approves; the loan is active and the tool shows On loan.
6. B has no approve button for their own request; a direct call is rejected (covered by tests).
7. Either party marks the loan returned; the tool is available again.
8. Make an admin (see above). The admin sees all loans, removes B's listing and marks A as trusted.
9. Check `auditLogs` in the Convex dashboard for each action.
10. Run `node scripts/sign-request.mjs GET /integrations/loans/overdue`, run the printed curl, then send a reminder POST twice and confirm the second is a duplicate.

## Production readiness

See [docs/PRODUCTION.md](docs/PRODUCTION.md).

## Project structure

```
app/                 Next.js routes: public page, sign-in/up, dashboard, admin, error boundaries
components/          UI: header, gates, tools/requests/loans/admin components, shadcn primitives in ui/
convex/              Schema, queries, mutations, seed, HTTP router
convex/integrations/ Outbound dispatch, overdue query, reminder and event status write-backs, HTTP actions
convex/lib/          Authz, audit, logging, dates, validation, HMAC, idempotency, signed HTTP wrapper
lib/                 Client helpers: error mapping, labels, date formatting, mutation hook
shared/constants.ts  Single source of truth for roles, categories, statuses, limits and HMAC settings
scripts/             sign-request.mjs for manual endpoint testing, check-n8n-exports.mjs for scanning n8n exports
n8n/workflows/       n8n workflow exports (request notification, overdue reminders, error handler)
tests/               vitest + convex-test suites
docs/                PLAN.md, WORKFLOW.md, PRODUCTION.md
```

## Known limitations

- The n8n workflows are defined in `n8n/workflows/` but not imported or published on n8n Cloud yet, so delivered events are not processed and notifications are not sent.
- The overdue endpoint reads at most 10 pages of 100 active overdue loans. If most of them were already reminded today, it can return fewer loans than `limit`, even when more eligible loans exist further on.
- List queries return at most 50 rows, and there is no "load more". The admin loans, listings and users lists return up to 200 rows; the admin audit log query returns up to 50.
- Dates are UTC calendar days for everyone; there are no per-user time zones.
- User rows are created and synced on sign-in. Deleting or renaming a user in Clerk is not pushed to Convex until their next sign-in, and never for deletions.
- The request notification workflow compares signatures with an n8n expression (`===`), which is not constant time. n8n's built-in nodes cannot compare in constant time.
```
