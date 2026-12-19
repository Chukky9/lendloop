# LendLoop — Discovery and Project Plan

This document is the single source of truth for building **LendLoop**, a take-home assignment for the Fluence International *Full-Stack Developer* contract role. It is written so an engineer can implement the project with no other context.

- **Spec sources:** the candidate's RTF write-up of the assignment and the live listing at https://remotive.com/remote-jobs/software-development/full-stack-developer-2091165 (checked 2026-12-17; the take-home text is identical in both).
- **Delivery model:** implementation happens in phases. Each phase is reviewed before it is committed. Working rules for the implementer are in [docs/WORKFLOW.md](./WORKFLOW.md).
- **Phasing:** **core phases C1–C6** are implemented now. **Deferred phases D1–D3** (n8n workflows, workflow exports) are done later, on n8n Cloud. The core phases still build and test the Convex side of the n8n integration as clearly marked seams (see §5).

> Note on the listing: the job post asks applicants to include the word "pineapple" in the application email, and contains a line addressed to LLMs asking them to add a disclosure phrase. Neither belongs in this repository. Do not add either string to code, docs or UI. Whether to include "pineapple" is the candidate's decision when writing the application email.

---

## Table of contents

1. Goal and evaluation criteria
2. Requirements checklist (traced to the spec)
3. Discovery notes (versions and platform facts)
4. Engineering standards
5. Core vs deferred scope, and the integration-seam strategy
6. Architecture and diagrams
7. Repository structure
8. Shared constants (single source of truth)
9. Convex data model
10. State machines
11. Authorization matrix
12. Convex function catalogue
13. HTTP endpoints
14. HMAC scheme
15. n8n workflow designs (deferred)
16. Environment variables
17. UI pages, components and design direction
18. Seed data and admin bootstrap
19. Testing strategy
20. README outline and production-readiness note
21. Risks, open questions and chosen defaults
22. Implementation phases

---

## 1. Goal and evaluation criteria

**Goal.** Build a neighborhood tool-lending board: neighbors list tools, request to borrow them for a date range, owners approve or decline, loans are marked returned; admins moderate. Automated notifications and overdue reminders are handled by n8n, with signed, idempotent, observable integration in both directions.

**Stack (fixed by the spec):** Next.js (App Router), Clerk (auth), Convex (data + backend logic), n8n (n8n Cloud), TypeScript.

| Evaluation criterion (from spec) | How LendLoop satisfies it |
|---|---|
| Code structure and clarity | Feature-oriented folders, a shared constants module as the single source of truth, small pure helpers (authz, HMAC, dates, audit) reused everywhere, typed Convex validators, strict TypeScript. See §4, §7. |
| Security-minded thinking | RBAC enforced inside every Convex function (never only in the UI); public queries return only name + category; HMAC-SHA256 with timestamp and replay window on every integration call; secrets only in env/credentials; append-only audit log; data minimization in automation payloads. See §11, §14. |
| UX and practicality | Clean minimal UI (Tailwind + shadcn/ui), clear availability badges, category filter, dedicated "My listings", "My requests", "Incoming requests" views, inline approve/decline/return actions, friendly error messages from typed Convex errors, empty states. See §17. |
| Integration design, reliability, error handling (n8n) | Outbound events via transactional outbox + scheduled action with retry/backoff; HMAC both ways; idempotency keys stored and checked on write-back; HTTP Request retries; an n8n error workflow that records failures back into Convex; automation log visible per loan. See §13–§15. |
| Documentation and reasoning | README with setup, env vars, architecture, security and data-minimization decisions; production-readiness note; this plan. See §20. |

---

## 2. Requirements checklist

Each requirement has an ID used by the phase acceptance criteria.

### Public page
| ID | Requirement | Phase |
|---|---|---|
| PUB-1 | Show the fictional company name **LendLoop**. | C4 |
| PUB-2 | Show a short tagline, e.g. "Borrow what you need. Lend what you don't." | C4 |
| PUB-3 | Show a read-only list of **available** tools with **name and category only** (no owner details), pulled from Convex. | C3 (query), C4 (UI) |
| PUB-4 | Show a **"Sign in to lend or borrow"** button wired to Clerk. | C4 |

### Authenticated experience
| ID | Requirement | Phase |
|---|---|---|
| AUTH-1 | Only signed-in users can list a tool with name, category (power tools, garden, kitchen, camping, etc.), condition, short description. | C3, C4 |
| AUTH-2 | Only signed-in users can request to borrow a tool for a date range. | C3, C4 |
| AUTH-3 | Only signed-in users can approve or decline requests on their own tools. | C3, C4 |
| AUTH-4 | Only signed-in users can mark a loan as returned. | C3, C4 |
| AUTH-5 | Show all tools with availability status, filterable by category. | C3, C4 |
| AUTH-6 | "My listings" view. | C3, C4 |
| AUTH-7 | "My requests" view. | C3, C4 |
| AUTH-8 | "Incoming requests" view. | C3, C4 |
| AUTH-9 | Nice, minimal layout. | C4 |

### Roles and rules
| ID | Requirement | Phase |
|---|---|---|
| RBAC-1 | Two roles: **admin** and **user**. | C2 |
| RBAC-2 | Admin can remove any listing. | C3 |
| RBAC-3 | Admin can view all loans. | C3, C4 |
| RBAC-4 | Admin can mark a lender as "Trusted Lender". | C2, C4 |
| RBAC-5 | User can create, edit and delete **only their own** listings. | C3 |
| RBAC-6 | User can act only on requests involving their own tools or their own borrowing. | C3 |
| RBAC-7 | RBAC enforced in Convex functions, not only in the UI. | C2, C3 |

### Automation with n8n
| ID | Requirement | Phase |
|---|---|---|
| N8N-1 | At least two n8n workflows. | D2 |
| N8N-2 | **Request notification:** when a borrow request is created or changes status, Convex calls an n8n webhook. | C5 (seam: outbox + scheduled action stub), D1 (wire), D2 (workflow) |
| N8N-3 | The workflow notifies the relevant user (logged mock notification is fine) using only the fields it needs. | D2 |
| N8N-4 | **Overdue reminders:** a scheduled workflow runs daily, fetches overdue loans from a Convex HTTP endpoint. | C5 (endpoint), D2 (workflow) |
| N8N-5 | It sends a reminder to each borrower and writes the reminder status back to Convex. | C5 (write-back endpoint), D2 |
| N8N-6 | Sign webhook payloads (HMAC with a shared secret) and verify signatures on the receiving side, in both directions. | C5 (HMAC helper + Convex verification), D1 (outbound signing), D2 (n8n verify/sign) |
| N8N-7 | Secrets in environment variables and n8n credentials, never in code or exported workflow JSON. | C1, C5, D1–D3 |
| N8N-8 | Write-backs idempotent so retries do not create duplicate records or reminders. | C5, D2 |
| N8N-9 | Failures handled with retries and an error workflow (or equivalent) so failed runs are visible and never fail silently. | C5 (failure recording seam), D1, D2 |
| N8N-10 | (Bonus) Show recent automation activity on each loan, e.g. "Reminder sent 2 days ago". | C5 (table + query), C5/C4 (UI) |

### Deliverables
| ID | Requirement | Phase |
|---|---|---|
| DEL-1 | GitHub repository with the app source code. | done (repo created) |
| DEL-2 | Exported n8n workflow JSON files in the repository. | D3 |
| DEL-3 | README: local setup (incl. n8n Cloud setup), env vars, architecture, security and data-minimization decisions. | C6 (minus n8n), D3 (n8n parts) |
| DEL-4 | Short note on what to change to run in production. | C6, D3 |

### Engineering standards (requested by the project owner)
| ID | Requirement | Phase |
|---|---|---|
| STD-1 | SOLID and DRY. | all |
| STD-2 | Proper Convex indexes; every query uses `withIndex`; no unindexed `filter` scans. | C2, C3, C5 |
| STD-3 | No N+1 queries; batch lookups; denormalize where justified. | C3, C5 |
| STD-4 | Single source of truth for datasets (categories, roles, statuses, conditions) in one shared constants module; validators derived from it. | C1 |
| STD-5 | Structured logging. | C1 onwards |
| STD-6 | Append-only audit log written for every state-changing mutation (actor, action, entity, before/after, timestamp). | C2 onwards |

---

## 3. Discovery notes (versions and platform facts)

Researched 2026-12-17 from the npm registry, Docker Hub and the official docs (docs.convex.dev, nextjs.org, clerk.com, docs.n8n.io).

### 3.1 Pinned versions

| Package | Pin | Note |
|---|---|---|
| `next` | 16.5.2 | App Router. Next 16 renamed `middleware.ts` to `proxy.ts` (middleware is deprecated). Minimum Node 20.9. |
| `react`, `react-dom` | 19.3.1 | Satisfies Clerk's peer range. |
| `@clerk/nextjs` | 7.15.1 | Supports Next ^16. On Next 16 the Clerk file is `proxy.ts`. |
| `convex` | 1.52.0 | Includes `convex/react-clerk` (`ConvexProviderWithClerk`). |
| `convex-test` | 0.0.76 | Mock backend for tests; peer `convex ^1.46.0`. |
| `vitest` | 4.1.12 | 4.x line (latest is 5.1.2; 4.x is chosen for maturity with convex-test). |
| `@edge-runtime/vm` | 5.0.0 | Test environment for convex-test. |
| `tailwindcss`, `@tailwindcss/postcss` | 4.3.5 | |
| `shadcn` (CLI) | 4.24.1 | Run with `npx shadcn@4.24.1`. |
| `class-variance-authority` / `clsx` / `tailwind-merge` | 0.7.1 / 2.1.1 / 3.7.3 | shadcn helpers. |
| `lucide-react` | 1.93.0 | Icons. |
| `date-fns` | 4.4.0 | Relative time for automation activity. |
| `typescript` | 5.9.3 | `eslint-config-next` 16.5.2 requires `typescript < 6.1.0`, so do **not** use TypeScript 7. |
| `eslint` | 9.39.5 | `eslint-config-next` requires >= 9. |
| `eslint-config-next` | 16.5.2 | |
| `@types/node` | 24.x (latest 24) | Box runs Node 24.22. |
| n8n | n8n Cloud | Hosted instance with a public https URL; hosted by n8n. |

Use exact versions (no `^`) in `package.json` and commit `package-lock.json`.

### 3.2 Next.js + Clerk + Convex integration

- **Provider order:** `<ClerkProvider>` wraps a client component that renders `<ConvexProviderWithClerk client={convex} useAuth={useAuth}>` (from `convex/react-clerk`, `useAuth` from `@clerk/nextjs`). `ConvexProviderWithClerk` must live in a Client Component because the root layout is a Server Component.
- **Clerk ↔ Convex link:** in the Clerk dashboard, activate the **Convex integration**. This replaces the older manual "JWT template named `convex`" step; the resulting token still carries audience `convex`. Copy the Clerk **Frontend API URL** (e.g. `https://verb-noun-00.clerk.accounts.dev`).
- **`convex/auth.config.ts`:**
  ```ts
  import { AuthConfig } from "convex/server";
  import { env } from "./_generated/server";
  export default {
    providers: [{ domain: env.CLERK_JWT_ISSUER_DOMAIN, applicationID: "convex" }],
  } satisfies AuthConfig;
  ```
  `CLERK_JWT_ISSUER_DOMAIN` is set on the deployment with `npx convex env set CLERK_JWT_ISSUER_DOMAIN https://<frontend-api>` and declared in `convex/convex.config.ts` via `defineApp({ env: { ... } })` for typed access.
- **Identity in functions:** `const identity = await ctx.auth.getUserIdentity()` returns `null` when signed out; `identity.subject` is the Clerk user id, `identity.tokenIdentifier` is issuer + subject, `identity.name`/`identity.email` may be present.
- **Route protection:** `proxy.ts` exports `clerkMiddleware()` with the standard matcher. Authorization is **not** done in the proxy; Convex functions are the enforcement point. Pages may redirect signed-out users for UX only.
- **Auth state in UI:** use Convex's `<Authenticated>`/`<Unauthenticated>`/`<AuthLoading>` or `useConvexAuth()`, not Clerk's `useAuth()`, when deciding whether Convex calls will be authenticated.

### 3.3 Storing users and roles

Convex docs describe two ways to mirror users into the database: (1) the client calls a mutation that stores `ctx.auth` identity info on login, or (2) the identity provider calls a webhook (Clerk uses svix-signed webhooks) on user changes.

**Decision: roles live in a Convex `users` table, and users are upserted on first authenticated load** (`users.ensureCurrent`). Reasons:
- Authorization is decided in Convex, transactionally, together with the data being changed. A role in the DB can be read in the same mutation; JWT claims can be stale until refresh.
- The admin "Trusted Lender" flag and role changes are app data, naturally stored next to the user.
- Other users' names/roles are needed for listings and admin views; the JWT only describes the caller.
- No public webhook endpoint is needed for user sync.
- Clerk `publicMetadata` is editable only via the Clerk Backend API and would require syncing anyway.

Clerk webhooks (svix) are listed as a production improvement (to catch deletions/renames promptly), not built now.

### 3.4 Convex platform facts

- **Schema/indexes:** `defineSchema`/`defineTable` with `v` validators; `.index("by_x", ["a","b"])`. Every index implicitly ends with `_creationTime`. Queries must use `.withIndex(...)` (project rule; see §4).
- **Function types:** `query`, `mutation` (transactional, deterministic), `action` (can `fetch`), `internalQuery`/`internalMutation`/`internalAction` (not callable from clients; recommended for anything that should not be public), `httpAction`.
- **HTTP actions:** defined with `httpAction`, routed in `convex/http.ts` via `httpRouter()`. Served at `https://<deployment>.convex.site`. They run in the default Convex runtime (no Node built-ins) and receive a standard `Request`; `await request.text()` gives the raw body needed for HMAC. They are not retried by Convex; the caller retries.
- **Scheduler:** `ctx.scheduler.runAfter(ms, internal.x.y, args)` from mutations/actions. Scheduled work is committed atomically with the mutation, which makes the outbox pattern reliable. Scheduled actions run **at most once** (not retried automatically), so retries must be scheduled explicitly by our code.
- **Env vars:** per deployment; `npx convex env set NAME value`, `npx convex env list --names-only`; readable via `process.env` or typed `env` from `./_generated/server` when declared in `convex.config.ts`.
- **Web Crypto:** the default Convex runtime provides `crypto`, `CryptoKey` and `SubtleCrypto`, so HMAC-SHA256 works in HTTP actions and actions without `"use node"`.
- **Testing:** `convex-test` + `vitest` + `@edge-runtime/vm`; `t.withIdentity({ subject, name })` simulates a signed-in user; HTTP routes can be exercised with `t.fetch("/path", init)`.

### 3.5 n8n facts (for the deferred phases)

- **Webhook node:** option **Raw Body** makes the node receive the body unparsed (exposed as binary data on the item), which allows verifying the HMAC over the exact bytes. **Respond: Using 'Respond to Webhook' Node** lets the workflow return specific status codes (401/409) via a **Respond to Webhook** node.
- **Crypto node (version 2):** the **Hmac** action supports SHA256 with HEX/BASE64 output and takes the secret from an **n8n Crypto credential** ("Hmac Secret"), so the secret never appears in the workflow JSON.
- **Code node:** `require('crypto')` works only if `NODE_FUNCTION_ALLOW_BUILTIN=crypto` is set (disabled by default). We avoid this dependency by using the Crypto node.
- **`$env` access:** `N8N_BLOCK_ENV_ACCESS_IN_NODE` defaults to `true`; expressions cannot read env vars unless it is set to `false`. Therefore URLs/secrets used by workflows come from **credentials** (Crypto credentials for secrets; the Convex base URL is not secret and is set in a config node) — we keep `N8N_BLOCK_ENV_ACCESS_IN_NODE` at its secure default.
- **Schedule Trigger:** daily at a chosen hour/minute; uses workflow timezone, else instance timezone (default America/New_York). Set `GENERIC_TIMEZONE=Africa/Lagos` and `TZ=Africa/Lagos`.
- **HTTP Request node:** node **Settings → Retry On Fail** with **Max Tries** and **Wait Between Tries**; **On Error → Continue (using error output)** to branch on failure. "Include Response Headers and Status" exposes status codes for branching.
- **Error workflow:** create a workflow starting with an **Error Trigger**; in each other workflow's **Settings → Error workflow**, select it. The error workflow must be published. Error Trigger only fires for automatic (production) runs, not manual tests.
- **Exports:** exported JSON contains credential **names and IDs** (not secret values) — replace IDs/names with neutral placeholders before committing. CLI: `n8n export:workflow --all --separate --output=/backup/workflows`.
- **Hosting:** n8n Cloud manages the instance, its storage and upgrades.
- **Reachability:** n8n Cloud reaches Convex at `https://<deployment>.convex.site`, and Convex reaches n8n Cloud at its public https URL.

### 3.6 n8n hosting (Convex cloud → n8n)

**Chosen: n8n Cloud.** The instance has a stable public https URL (`https://<instance>.app.n8n.cloud`), so Convex can call its webhooks directly and nothing else needs to be hosted. `N8N_WEBHOOK_BASE_URL` on the Convex deployment holds that URL. n8n Cloud reaches Convex at `https://<deployment>.convex.site`.


## 4. Engineering standards

These apply to every phase. Each phase's acceptance criteria includes a standards check.

1. **SOLID and DRY.**
   - Single responsibility: one module per concern (`convex/lib/authz.ts`, `convex/lib/audit.ts`, `convex/lib/logger.ts`, `convex/lib/hmac.ts`, `convex/lib/dates.ts`, `convex/lib/automation.ts`).
   - Open/closed: status transitions are driven by tables/maps keyed by status (e.g. `ALLOWED_TRANSITIONS`), not scattered `if` chains.
   - Liskov/interface segregation: helpers take narrow typed inputs; UI components receive only the props they render.
   - Dependency inversion: business mutations call the `AutomationDispatcher` interface (§5.2), not n8n directly.
   - DRY: no duplicated validation, permission checks, status strings or category lists. Shared logic lives in helpers; shared literals live in `shared/constants.ts`.
2. **Indexes.** Every table declares the indexes its queries need (§9). Every database read uses `.withIndex(...)`. `.filter()` is not used to scan a table; if a query seems to need a filter, add an index (compound if needed) instead. Bounded reads use `.take(n)` or pagination.
3. **No N+1.** When a list needs related documents (e.g. tool name and owner name for each request), collect the distinct ids, load them in one batch (`Promise.all` over unique ids, or a lookup map), then join in memory. Denormalize where justified and document it (e.g. `borrowRequests.lenderId`, `tools.ownerName` snapshot is **not** stored; owner display name is read from `users` by batch).
4. **Single source of truth for datasets.** Categories, conditions, roles, tool statuses, request statuses, loan statuses, automation kinds/statuses and audit actions are defined **once** in `shared/constants.ts` as `as const` arrays/objects. Convex validators are derived from them (`literalUnion`), TypeScript types are derived with `typeof`, and UI selects/badges map over the same arrays. No string literal for these values appears elsewhere.
5. **Structured logging.** Use `convex/lib/logger.ts`: `log.info(event, fields)`, `log.warn`, `log.error` emit a single JSON line `{ level, event, ts, requestId?, ...fields }`. No `console.log` of free text in Convex code (lint rule `no-console` with an exception only inside the logger). Never log secrets, signatures, tokens, emails or full request bodies. Next.js server code uses the same logger shape via `lib/logger.ts` re-exporting or mirroring it.
6. **Audit trail.** `auditLogs` is append-only: code only ever `insert`s; there is no mutation that patches or deletes audit rows, and no public function exposes writes. Every state-changing mutation (create/update/delete/soft-delete, status transitions, role/trust changes, integration write-backs) calls `recordAudit(ctx, {...})` in the same transaction with: `actorType` (`user` | `system` | `integration`), `actorUserId` (nullable), `actorRole`, `action`, `entityType`, `entityId`, `before` (snapshot or null), `after` (snapshot or null), `at` (ms timestamp), optional `requestId`/correlation id. Snapshots exclude nothing sensitive here because these tables hold no secrets, but they must not include Clerk tokens.
7. **Validation.** Every public Convex function declares `args` validators; strings are trimmed and length-checked server-side; dates validated as `YYYY-MM-DD`.
8. **Errors.** Throw `ConvexError({ code, message })` with codes from `shared/constants.ts` (`UNAUTHENTICATED`, `FORBIDDEN`, `NOT_FOUND`, `INVALID_STATE`, `VALIDATION`, `CONFLICT`). The UI maps codes to friendly messages.
9. **Secrets.** Only in env vars / n8n credentials. `.env.example` files hold placeholders. Nothing secret in code, logs, workflow JSON or docs.
10. **No attribution.** No tool/assistant names or "generated by" markers anywhere.

Reviewer greps used for standards (run from repo root):
```bash
rg -n "\.filter\(" convex --glob '!_generated'          # expect no matches (or justified, commented index-range use only)
rg -n "console\.(log|warn|error)" convex app lib components --glob '!**/logger.ts'
rg -n '"(pending|approved|declined|cancelled|active|returned|admin|power_tools)"' convex app components lib --glob '!**/shared/constants.ts'
rg -n "db\.(patch|delete|replace)\(\s*[\"']auditLogs" convex
rg -n "TODO\(n8n\)" convex
```

---

## 5. Core vs deferred scope, and the integration-seam strategy

### 5.1 Split

| Set | Phases | Contents |
|---|---|---|
| **Core (now)** | C1–C6 | Project scaffold, shared constants, logging, Next.js + Clerk + Convex wiring, users/roles, audit log, tools, borrow requests, loans, RBAC, UI for all views, admin views, automation activity UI, the Convex side of the n8n integration (seams), fully tested HMAC helper, tests, README minus n8n sections. |
| **Deferred (later, after n8n exists)** | D1–D3 | Outbound signed delivery from Convex to n8n, n8n workflows (request notification, overdue reminders, error workflow), workflow JSON exports, end-to-end integration tests, README n8n sections. |

### 5.2 Seam strategy (decision)

**Chosen approach: build the HMAC helper fully, now, with tests; build the Convex HTTP endpoints fully, now, with signature verification and idempotency; leave the outbound delivery to n8n as a no-op stub behind an interface, with `TODO(n8n)` comments.**

Why:
- The HMAC helper and the inbound endpoints are pure Convex/Web-Crypto code. They can be built and unit/integration tested today without n8n (tests sign requests with the helper and call `t.fetch`). Building them now means the deferred phases only add n8n-side logic.
- The outbound call cannot be exercised without a reachable n8n URL, so it is stubbed. The **trigger points, outbox rows and scheduling are real** so that enabling delivery later is a one-function change.

Seams and their core-phase state:

| Seam | Core state | Deferred change |
|---|---|---|
| Outbound trigger point in request mutations | Mutations write an `integrationEvents` outbox row in the same transaction and call `automation.scheduleDispatch(ctx, eventId)`. | none |
| Scheduled action stub | `convex/integrations/dispatch.ts` → `internal.integrations.dispatch.dispatchEvent`: loads the event, logs `integration.dispatch.deferred`, leaves status `pending`. Marked `// TODO(n8n): ...`. | Implement signing + POST to `N8N_WEBHOOK_BASE_URL + N8N_REQUEST_EVENTS_PATH`, retries with backoff, status updates. |
| `AutomationDispatcher` interface | `convex/lib/automation.ts` defines the interface and the stub implementation. | Swap in the real implementation if desired; mutations stay unchanged. |
| Overdue-loans HTTP endpoint | `GET /integrations/loans/overdue` fully implemented: verifies HMAC, returns minimal overdue loan list. | n8n calls it. |
| Reminder write-back endpoint | `POST /integrations/reminders` fully implemented: verifies HMAC, idempotent insert into `automationLogs`, updates loan reminder fields, audit. | n8n calls it. |
| Delivery status callback | `POST /integrations/events/status` implemented (used by n8n to report notification delivered/failed and by the error workflow). | n8n calls it. |
| HMAC helper interfaces | `convex/lib/hmac.ts` fully implemented and tested; also a Node script `scripts/sign-request.mjs` for manual testing with curl. | n8n reproduces the same canonical string with the Crypto node. |
| Automation log table | `automationLogs` defined, written by write-back endpoint, read by loan activity query and UI. | Dispatch results also logged. |
| Env var placeholders | `convex/convex.config.ts` declares optional integration vars; `.env.example` lists them. | Values set. |

Every seam carries a comment of the form:
```ts
// TODO(n8n)[D1]: Sign the payload with HMAC (convex/lib/hmac.ts) and POST it to
//   `${N8N_WEBHOOK_BASE_URL}${N8N_REQUEST_EVENTS_PATH}` with headers defined in docs/PLAN.md §14.
//   On non-2xx or network error, record a failed attempt and reschedule with backoff (see §13.5).
```

---

## 6. Architecture and diagrams

### 6.1 Components

```mermaid
flowchart LR
  subgraph Browser
    UI[Next.js App Router UI<br/>React client components]
  end
  subgraph Clerk
    CL[Clerk<br/>sign-in, sessions, JWT aud=convex]
  end
  subgraph Convex["Convex deployment"]
    Q[Queries / Mutations<br/>RBAC enforced here]
    DB[(Tables: users, tools,<br/>borrowRequests, loans,<br/>integrationEvents,<br/>automationLogs, auditLogs)]
    SCH[Scheduler]
    ACT[dispatch action<br/>stub in core / signed POST in D1]
    HTTP[HTTP actions<br/>convex/http.ts<br/>HMAC verified]
  end
  subgraph N8N["n8n Cloud"]
    WH[Webhook: request events]
    CRON[Schedule: daily overdue]
    ERR[Error workflow]
  end

  UI -- Clerk session --> CL
  UI -- queries/mutations with JWT --> Q
  Q --> DB
  Q -- outbox row + runAfter --> SCH --> ACT
  ACT -- signed webhook --> WH
  CRON -- signed GET overdue --> HTTP
  CRON -- signed POST reminders --> HTTP
  ERR -- signed POST status --> HTTP
  WH -- signed POST status --> HTTP
  HTTP --> DB
```

### 6.2 Request notification sequence

```mermaid
sequenceDiagram
  participant B as Borrower (browser)
  participant C as Convex mutation
  participant O as integrationEvents (outbox)
  participant S as Scheduler
  participant A as dispatch action
  participant N as n8n webhook workflow
  B->>C: borrowRequests.create(toolId, startDate, endDate)
  C->>C: authz + validation
  C->>C: insert request (pending)
  C->>C: recordAudit(...)
  C->>O: insert event {type: request.created, status: pending}
  C->>S: runAfter(0, dispatch.dispatchEvent, {eventId})
  C-->>B: requestId
  Note over A: Core: stub logs "deferred" and leaves event pending (TODO(n8n)[D1])
  S->>A: dispatchEvent(eventId)
  A->>A: build minimal payload, sign HMAC
  A->>N: POST /webhook/lendloop-request-events<br/>X-LendLoop-Signature, -Timestamp, -Idempotency-Key
  N->>N: verify signature + timestamp (Crypto node)
  alt invalid
    N-->>A: 401
  else valid
    N->>N: dedupe by idempotency key, log mock notification
    N->>C: POST /integrations/events/status (signed) {eventId, status: sent}
    C->>C: verify HMAC, idempotent update, automationLogs + audit
    N-->>A: 200 {ok: true}
    A->>O: mark delivered
  end
  opt failure after retries
    A->>O: mark failed, automationLogs(failed)
  end
```

### 6.3 Overdue reminder sequence

```mermaid
sequenceDiagram
  participant T as n8n Schedule Trigger (daily)
  participant N as n8n overdue workflow
  participant H as Convex HTTP actions
  participant D as Convex DB
  T->>N: daily 08:00 Africa/Lagos
  N->>N: build signed GET (empty body)
  N->>H: GET /integrations/loans/overdue (signed headers)
  H->>H: verify HMAC + timestamp window
  H->>D: loans by_status_dueDate (active, dueDate < today), excluding already reminded today
  H-->>N: 200 {date, loans:[{loanId, toolName, borrowerName, dueDate, daysOverdue}]}
  loop each loan
    N->>N: log mock reminder to borrower
    N->>H: POST /integrations/reminders (signed)<br/>Idempotency-Key: reminder:{loanId}:{date}
    H->>H: verify HMAC
    H->>D: automationLogs by_idempotencyKey
    alt key seen before
      H-->>N: 200 {duplicate: true}
    else new
      H->>D: insert automationLogs, patch loan reminder fields, audit
      H-->>N: 200 {duplicate: false}
    end
  end
  opt any node fails after retries
    N->>N: error workflow (Error Trigger)
    N->>H: POST /integrations/events/status {kind: overdue.run_failed, ...}
  end
```

---

## 7. Repository structure

Target structure after all phases (deferred files marked):

```
lendloop/
├─ app/
│  ├─ layout.tsx                  # ClerkProvider > ConvexClientProvider, header
│  ├─ page.tsx                    # public landing: name, tagline, available tools, sign-in
│  ├─ sign-in/[[...sign-in]]/page.tsx
│  ├─ sign-up/[[...sign-up]]/page.tsx
│  ├─ dashboard/
│  │  ├─ layout.tsx               # signed-in shell + nav tabs
│  │  ├─ page.tsx                 # all tools + availability + category filter
│  │  ├─ listings/page.tsx        # My listings
│  │  ├─ listings/new/page.tsx    # list a tool
│  │  ├─ listings/[toolId]/edit/page.tsx
│  │  ├─ requests/page.tsx        # My requests
│  │  ├─ incoming/page.tsx        # Incoming requests
│  │  └─ loans/[loanId]/page.tsx  # loan detail + automation activity
│  ├─ admin/
│  │  ├─ layout.tsx               # UX guard only (server checks role via Convex)
│  │  ├─ loans/page.tsx           # all loans
│  │  ├─ listings/page.tsx        # all listings, remove any
│  │  └─ users/page.tsx           # mark Trusted Lender
│  ├─ globals.css
│  └─ not-found.tsx
├─ components/
│  ├─ ConvexClientProvider.tsx
│  ├─ EnsureUser.tsx              # calls users.ensureCurrent after sign-in
│  ├─ SiteHeader.tsx
│  ├─ tools/ (ToolCard, ToolList, CategoryFilter, AvailabilityBadge, ToolForm, DeleteToolDialog)
│  ├─ requests/ (BorrowRequestDialog, RequestRow, RequestStatusBadge, IncomingRequestRow)
│  ├─ loans/ (LoanRow, MarkReturnedButton, AutomationActivity)
│  ├─ admin/ (AdminNav, TrustedLenderToggle)
│  └─ ui/                         # shadcn/ui primitives
├─ convex/
│  ├─ schema.ts
│  ├─ convex.config.ts
│  ├─ auth.config.ts
│  ├─ http.ts
│  ├─ users.ts
│  ├─ tools.ts
│  ├─ borrowRequests.ts
│  ├─ loans.ts
│  ├─ automation.ts               # loan activity queries
│  ├─ admin.ts                    # admin listings/loans/users views
│  ├─ seed.ts                     # internal seed + admin bootstrap helpers
│  ├─ integrations/
│  │  ├─ dispatch.ts              # scheduled action (stub in core)
│  │  ├─ httpOverdue.ts
│  │  ├─ httpReminders.ts
│  │  └─ httpEventStatus.ts
│  ├─ lib/
│  │  ├─ authz.ts
│  │  ├─ audit.ts
│  │  ├─ logger.ts
│  │  ├─ errors.ts
│  │  ├─ validators.ts            # derived validators + input validation
│  │  ├─ dates.ts
│  │  ├─ hmac.ts
│  │  ├─ automation.ts            # AutomationDispatcher interface + outbox helpers
│  │  └─ loaders.ts               # batch loaders (no N+1)
│  └─ _generated/
├─ shared/
│  └─ constants.ts                # single source of truth
├─ lib/
│  ├─ utils.ts                    # cn()
│  └─ errors.ts                   # ConvexError code → message
├─ tests/
│  ├─ helpers.ts                  # convex-test setup, identity factories
│  ├─ users.test.ts
│  ├─ tools.test.ts
│  ├─ borrowRequests.test.ts
│  ├─ loans.test.ts
│  ├─ admin.test.ts
│  ├─ audit.test.ts
│  ├─ hmac.test.ts
│  └─ http.test.ts
├─ scripts/
│  ├─ sign-request.mjs            # signs a request for curl testing of HTTP endpoints
│  └─ check-n8n-exports.mjs       # (deferred) scans exported JSON for secrets
├─ n8n/                           # (deferred)
│  └─ workflows/
│     ├─ request-notification.json
│     ├─ overdue-reminders.json
│     └─ error-handler.json
├─ docs/
│  ├─ PLAN.md
│  ├─ WORKFLOW.md
│  └─ PRODUCTION.md
├─ proxy.ts
├─ .env.example
├─ .env.convex.example
├─ vitest.config.ts
├─ eslint.config.mjs
├─ next.config.ts
├─ tsconfig.json
├─ package.json
├─ package-lock.json
├─ .gitignore
└─ README.md
```

`shared/constants.ts` must be importable from both `convex/` and the Next.js app. Convex bundles relative imports outside the `convex/` folder; if the bundler rejects it, move the file to `convex/shared/constants.ts` and import it from the app via `@/convex/shared/constants`. Decide in C1 and record it in the phase report.

---

## 8. Shared constants (single source of truth)

`shared/constants.ts` (shape; exact formatting up to the implementer):

```ts
export const ROLES = ["user", "admin"] as const;
export type Role = (typeof ROLES)[number];

export const TOOL_CATEGORIES = [
  { value: "power_tools", label: "Power tools" },
  { value: "hand_tools", label: "Hand tools" },
  { value: "garden", label: "Garden" },
  { value: "kitchen", label: "Kitchen" },
  { value: "camping", label: "Camping" },
  { value: "ladders", label: "Ladders" },
  { value: "other", label: "Other" },
] as const;
export type ToolCategory = (typeof TOOL_CATEGORIES)[number]["value"];

export const TOOL_CONDITIONS = [
  { value: "new", label: "New" },
  { value: "good", label: "Good" },
  { value: "fair", label: "Fair" },
  { value: "worn", label: "Worn" },
] as const;
export type ToolCondition = (typeof TOOL_CONDITIONS)[number]["value"];

export const TOOL_STATUSES = ["available", "removed"] as const;      // "lent" is derived
export const REQUEST_STATUSES = ["pending", "approved", "declined", "cancelled"] as const;
export const LOAN_STATUSES = ["active", "returned"] as const;         // "overdue" is derived

export const INTEGRATION_EVENT_TYPES = [
  "request.created", "request.approved", "request.declined", "request.cancelled", "loan.returned",
] as const;
export const INTEGRATION_EVENT_STATUSES = ["pending", "delivered", "failed", "skipped"] as const;

export const AUTOMATION_KINDS = [
  "request_notification", "overdue_reminder", "overdue_run", "error_report",
] as const;
export const AUTOMATION_STATUSES = ["queued", "sent", "failed", "skipped"] as const;

export const AUDIT_ACTIONS = [
  "user.created", "user.profile_synced", "user.role_changed", "user.trusted_set",
  "tool.created", "tool.updated", "tool.deleted", "tool.removed_by_admin",
  "request.created", "request.approved", "request.declined", "request.cancelled",
  "request.auto_declined", "loan.created", "loan.returned",
  "integration.event_queued", "integration.event_status_changed",
  "reminder.recorded", "automation.failure_recorded", "seed.completed",
] as const;

export const ERROR_CODES = ["UNAUTHENTICATED","FORBIDDEN","NOT_FOUND","INVALID_STATE","VALIDATION","CONFLICT"] as const;

export const LIMITS = {
  toolName: { min: 2, max: 80 },
  toolDescription: { max: 500 },
  requestMessage: { max: 300 },
  maxBorrowDays: 30,
  listPageSize: 50,
} as const;

export const APP = { name: "LendLoop", tagline: "Borrow what you need. Lend what you don't." } as const;

export const HMAC = {
  signatureHeader: "x-lendloop-signature",
  timestampHeader: "x-lendloop-timestamp",
  idempotencyHeader: "x-lendloop-idempotency-key",
  signaturePrefix: "v1=",
  toleranceSeconds: 300,
} as const;
```

Validator derivation in `convex/lib/validators.ts`:

```ts
import { v, Validator } from "convex/values";
export const literalUnion = <T extends string>(values: readonly T[]) =>
  v.union(...values.map((x) => v.literal(x))) as unknown as Validator<T>;

export const roleValidator = literalUnion(ROLES);
export const categoryValidator = literalUnion(TOOL_CATEGORIES.map((c) => c.value));
// ...same for condition, statuses, event types, audit actions
```

---

## 9. Convex data model

All timestamps are milliseconds since epoch (`number`). All calendar dates are strings `YYYY-MM-DD` (UTC day), which compare correctly as strings.

### 9.1 `users`
| Field | Type | Notes |
|---|---|---|
| clerkUserId | string | `identity.subject` |
| tokenIdentifier | string | `identity.tokenIdentifier` |
| name | string | display name from identity, fallback "Neighbor" |
| email | optional string | stored for the owner's own account only; never sent to n8n or shown to other users |
| role | Role | default `"user"` |
| isTrustedLender | boolean | default `false` |
| createdAt / updatedAt | number | |

Indexes: `by_clerkUserId` [clerkUserId], `by_tokenIdentifier` [tokenIdentifier], `by_role` [role].

### 9.2 `tools`
| Field | Type | Notes |
|---|---|---|
| ownerId | Id<users> | |
| name | string | 2–80 chars |
| category | ToolCategory | |
| condition | ToolCondition | |
| description | string | ≤ 500 chars |
| status | "available" \| "removed" | soft delete sets "removed" |
| removedAt | optional number | |
| removedBy | optional Id<users> | |
| createdAt / updatedAt | number | |

Indexes: `by_owner` [ownerId, status], `by_status` [status], `by_status_category` [status, category].

Availability shown in the UI is **derived**: a non-removed tool is "On loan" if it has a loan with status `active` (lookup via `loans.by_tool_status`), otherwise "Available". The public page lists only tools that are available and not on loan.

### 9.3 `borrowRequests`
| Field | Type | Notes |
|---|---|---|
| toolId | Id<tools> | |
| borrowerId | Id<users> | |
| lenderId | Id<users> | **denormalized** copy of `tool.ownerId` at request time, so "Incoming requests" is one indexed query instead of "my tools → requests per tool" (N+1). Ownership does not change (no transfer feature). |
| startDate / endDate | string | inclusive range |
| message | optional string | ≤ 300 chars |
| status | RequestStatus | |
| decidedAt | optional number | |
| decidedBy | optional Id<users> | |
| loanId | optional Id<loans> | set on approval |
| createdAt / updatedAt | number | |

Indexes: `by_borrower` [borrowerId], `by_lender_status` [lenderId, status], `by_tool_status` [toolId, status], `by_borrower_tool_status` [borrowerId, toolId, status].

### 9.4 `loans`
| Field | Type | Notes |
|---|---|---|
| requestId | Id<borrowRequests> | unique per loan |
| toolId | Id<tools> | |
| borrowerId | Id<users> | |
| lenderId | Id<users> | denormalized, as above |
| toolName | string | **denormalized** snapshot for list views and automation payloads |
| startDate | string | |
| dueDate | string | = request endDate; overdue when `status = active` and `dueDate < today` |
| status | LoanStatus | |
| returnedAt | optional number | |
| returnedBy | optional Id<users> | |
| reminderCount | number | default 0 |
| lastReminderAt | optional number | |
| lastReminderDate | optional string | UTC date of last reminder, used to skip already-reminded loans |
| createdAt / updatedAt | number | |

Indexes: `by_request` [requestId], `by_tool_status` [toolId, status], `by_borrower` [borrowerId], `by_lender` [lenderId], `by_status_dueDate` [status, dueDate], `by_status` [status].

### 9.5 `integrationEvents` (transactional outbox)
| Field | Type | Notes |
|---|---|---|
| eventType | IntegrationEventType | |
| requestId | Id<borrowRequests> | |
| loanId | optional Id<loans> | |
| recipientId | Id<users> | who should be notified |
| recipientRole | "borrower" \| "lender" | |
| status | IntegrationEventStatus | pending → delivered / failed / skipped |
| attempts | number | |
| lastAttemptAt | optional number | |
| lastError | optional string | short message, no payload |
| idempotencyKey | string | `evt:{eventId}` equivalent: `"event:" + _id` filled right after insert, or a generated UUID |
| createdAt / updatedAt | number | |

Indexes: `by_status` [status], `by_request` [requestId], `by_idempotencyKey` [idempotencyKey].

Payload sent to n8n (built at dispatch time, minimal): `{ eventId, eventType, occurredAt, requestId, loanId?, toolName, startDate, endDate, recipient: { userId, displayName, role } }`. No emails, no descriptions, no messages.

### 9.6 `automationLogs` (automation activity)
| Field | Type | Notes |
|---|---|---|
| kind | AutomationKind | |
| status | AutomationStatus | |
| loanId | optional Id<loans> | |
| requestId | optional Id<borrowRequests> | |
| integrationEventId | optional Id<integrationEvents> | |
| idempotencyKey | string | e.g. `reminder:{loanId}:{YYYY-MM-DD}` |
| reminderDate | optional string | |
| source | "convex" \| "n8n" | |
| detail | optional string | short, non-PII |
| createdAt | number | |

Indexes: `by_idempotencyKey` [idempotencyKey], `by_loan` [loanId], `by_request` [requestId], `by_kind_createdAt` [kind, createdAt].

### 9.7 `auditLogs` (append-only)
| Field | Type |
|---|---|
| actorType | "user" \| "system" \| "integration" |
| actorUserId | optional Id<users> |
| actorRole | optional Role |
| action | AuditAction |
| entityType | "user" \| "tool" \| "borrowRequest" \| "loan" \| "integrationEvent" \| "automationLog" |
| entityId | string |
| before | optional any (JSON snapshot) |
| after | optional any (JSON snapshot) |
| correlationId | optional string (e.g. idempotency key) |
| at | number |

Indexes: `by_entity` [entityType, entityId], `by_actor` [actorUserId], `by_action` [action].

### 9.8 Idempotency keys
| Operation | Key | Stored in | Behaviour on repeat |
|---|---|---|---|
| Outbound request event | `event:{integrationEventId}` | `integrationEvents.idempotencyKey` | n8n dedupes notifications by this key; status callback is idempotent |
| Reminder write-back | `reminder:{loanId}:{YYYY-MM-DD}` (UTC date) | `automationLogs.idempotencyKey` | returns `{ duplicate: true }`, no new row, no counter increment, except the one-time `failed` → `sent` upgrade below |
| Event status callback | `status:{eventId}:{status}` or `run:{encodeURIComponent(workflow)}:{encodeURIComponent(executionId)}` for failures | `automationLogs.idempotencyKey` | returns duplicate |

Keys are sent in the `X-LendLoop-Idempotency-Key` header and are covered by the signature.

Notes:
- **Run key encoding.** The workflow and execution id in the run key are percent-encoded (`encodeURIComponent`) because idempotency keys travel in the `X-LendLoop-Idempotency-Key` HTTP header, which must be ASCII, and workflow names can contain non-ASCII characters (e.g. the en dash in "LendLoop – Overdue reminders"). n8n and Convex must build the key the same way. `convex/lib/idempotency.ts` is the single builder of every key format on the Convex side; n8n must reproduce it.
- **Reminder upgrade exception.** If the stored reminder row is `failed` and a later call with the same key reports `sent` while the loan is still active, the existing row is upgraded once to `sent`: `reminderCount` goes up by 1, `lastReminderAt` and `lastReminderDate` are set, and a `reminder.recorded` audit row is written. It stays one row and is counted once. Every other repeat returns `{ duplicate: true }` with no change.

---

## 10. State machines

### 10.1 Borrow request
```mermaid
stateDiagram-v2
  [*] --> pending: borrower creates request
  pending --> approved: lender approves (creates loan)
  pending --> declined: lender declines
  pending --> cancelled: borrower cancels
  pending --> declined: auto-declined when tool removed or overlapping request approved
  approved --> [*]
  declined --> [*]
  cancelled --> [*]
```

### 10.2 Loan
```mermaid
stateDiagram-v2
  [*] --> active: request approved
  active --> returned: lender or borrower marks returned
  returned --> [*]
  note right of active: "overdue" is derived: active AND dueDate < today (UTC)
```

Rules:
- A borrower cannot request their own tool.
- Dates: `startDate >= today`, `endDate >= startDate`, range ≤ `LIMITS.maxBorrowDays`.
- A borrower may have at most one `pending` request per tool.
- Approving a request: request must be `pending`; tool must not be removed; tool must have no `active` loan and no approved loan overlapping the date range (overlap: `a.start <= b.end && b.start <= a.end`). On approval create the loan, and auto-decline other `pending` requests for the same tool whose ranges overlap (each auto-decline writes audit + queues a notification event to that borrower).
- Cancelling: only the borrower, only while `pending`.
- Mark returned: lender or borrower of that loan, only while `active`. (Admin is not required to; admins only view loans, per spec.)
- Removing/deleting a tool: owner deletes own tool, admin removes any tool. Both are soft deletes (`status = "removed"`). Not allowed while the tool has an `active` loan. Pending requests on the tool are auto-declined (audit + notification event).
- Notification events are queued for: request.created (recipient: lender), request.approved / declined / cancelled (recipient: borrower; for cancelled: lender), loan.returned (recipient: the other party), auto-declines (recipient: borrower).

---

## 11. Authorization matrix

Helpers in `convex/lib/authz.ts`:
- `getCurrentUserOrNull(ctx)` → user doc or null (looks up `users.by_clerkUserId` with `identity.subject`).
- `requireUser(ctx)` → throws `UNAUTHENTICATED` if signed out or no user row.
- `requireAdmin(ctx)` → `requireUser` + role check, throws `FORBIDDEN`.
- `requireOwnerOrAdmin(ctx, ownerId)`, `assertCanActOnRequest(ctx, request)`, `assertCanActOnLoan(ctx, loan)`.

| Actor | Action | Convex function | Enforcement |
|---|---|---|---|
| Anonymous | View public available tools (name, category) | `tools.listPublicAvailable` | No auth; returns only `{ _id, name, category }`. |
| Signed-in | Ensure/sync own user row | `users.ensureCurrent` | Requires identity; writes only the caller's row. |
| Signed-in | View own profile/role | `users.me` | Identity → own row only. |
| Signed-in | Browse all tools with availability, filter by category | `tools.listForMembers` | `requireUser`. Returns owner **display name** and trusted flag, never email. |
| Signed-in | Create listing | `tools.create` | `requireUser`; `ownerId` = caller, never from args. |
| Owner | Edit own listing | `tools.update` | `requireUser`; `tool.ownerId === me` else `FORBIDDEN` (admin does not edit others' listings). |
| Owner | Delete own listing | `tools.remove` | `requireUser`; owner check. |
| Admin | Remove any listing | `tools.adminRemove` | `requireAdmin`. |
| Borrower | Request to borrow | `borrowRequests.create` | `requireUser`; borrower = caller; not own tool. |
| Borrower | Cancel own pending request | `borrowRequests.cancel` | `requireUser`; `request.borrowerId === me`. |
| Borrower | View "My requests" | `borrowRequests.listMine` | `requireUser`; index `by_borrower` on caller. |
| Lender | View "Incoming requests" | `borrowRequests.listIncoming` | `requireUser`; index `by_lender_status` on caller. |
| Lender | Approve / decline request on own tool | `borrowRequests.approve`, `borrowRequests.decline` | `requireUser`; `request.lenderId === me`. |
| Owner | View "My listings" | `tools.listMine` | `requireUser`; index `by_owner` on caller. |
| Lender or borrower | View own loans | `loans.listMine` | `requireUser`; union of `by_lender` and `by_borrower` on caller. |
| Lender or borrower | Mark loan returned | `loans.markReturned` | `requireUser`; caller is `lenderId` or `borrowerId`. |
| Lender, borrower, admin | View loan detail + automation activity | `loans.get`, `automation.listForLoan` | `requireUser`; participant or admin. |
| Admin | View all loans | `admin.listLoans` | `requireAdmin`. |
| Admin | View all listings | `admin.listTools` | `requireAdmin`. |
| Admin | List users / lenders | `admin.listUsers` | `requireAdmin`. |
| Admin | Mark/unmark Trusted Lender | `users.adminSetTrustedLender` | `requireAdmin`. |
| Admin | View audit log (optional) | `admin.listAuditLogs` | `requireAdmin`; read-only. |
| Integration (n8n) | Fetch overdue loans / write reminders / report status | HTTP actions | HMAC signature + timestamp; no user identity. |

UI hides controls the user cannot use, but every rule above is enforced server-side. Tests prove it by calling functions directly with other identities.

---

## 12. Convex function catalogue

Notation: **P** public, **I** internal. All args validated. "Audit" lists the audit action written.

### users.ts
| Function | Kind | Args | Authz | Behaviour / audit |
|---|---|---|---|---|
| `ensureCurrent` | P mutation | `{}` | identity required | Upsert caller by `by_clerkUserId`; new users get `role: "user"`, `isTrustedLender: false`. If `ADMIN_BOOTSTRAP_CLERK_USER_ID` equals the caller's Clerk id, set `role: "admin"` (audit `user.role_changed`, actor system). Audit `user.created` / `user.profile_synced` (only when something changed). |
| `me` | P query | `{}` | identity optional | Returns `{ _id, name, role, isTrustedLender } \| null`. |
| `adminSetTrustedLender` | P mutation | `{ userId: v.id("users"), trusted: v.boolean() }` | admin | Patch flag; audit `user.trusted_set`. |

### tools.ts
| Function | Kind | Args | Authz | Behaviour / audit |
|---|---|---|---|---|
| `listPublicAvailable` | P query | `{}` | none | `tools.by_status = available`, exclude tools with an active loan (batch over `loans.by_status = active`, build a Set of toolIds — one extra indexed query, not per tool). Returns `[{ _id, name, category }]`, max 100. |
| `listForMembers` | P query | `{ category: v.optional(categoryValidator) }` | user | Uses `by_status_category` (or `by_status`), active loans loaded once via `loans.by_status`; owners loaded in one batch via `loaders.loadUsers`. Returns name, category, condition, description, ownerName, ownerIsTrusted, availability, isOwn. |
| `listMine` | P query | `{}` | user | `by_owner` [me, available] plus removed? Show available and removed with status. Returns active loan info and pending request count (batch). |
| `getForEdit` | P query | `{ toolId }` | owner | Owner check. |
| `create` | P mutation | `{ name, category, condition, description }` | user | Validate lengths; insert; audit `tool.created`. |
| `update` | P mutation | `{ toolId, name?, category?, condition?, description? }` | owner | Owner check; audit `tool.updated` with before/after. |
| `remove` | P mutation | `{ toolId }` | owner | Owner check; refuse if active loan (`CONFLICT`); soft delete; auto-decline pending requests; audit `tool.deleted`. |
| `adminRemove` | P mutation | `{ toolId, reason: v.optional(v.string()) }` | admin | Same effects; audit `tool.removed_by_admin`. |

### borrowRequests.ts
| Function | Kind | Args | Authz | Behaviour / audit |
|---|---|---|---|---|
| `create` | P mutation | `{ toolId, startDate, endDate, message? }` | user | Validate dates, not own tool, tool available, no duplicate pending. Insert with `lenderId = tool.ownerId`. Audit `request.created`. Queue integration event `request.created` → lender (**trigger point**, `automation.queueEvent`). |
| `cancel` | P mutation | `{ requestId }` | borrower | Must be borrower and `pending`. Audit `request.cancelled`. Queue `request.cancelled` → lender. |
| `approve` | P mutation | `{ requestId }` | lender | Lender check, `pending`, overlap rules (§10). Create loan, set `loanId`. Auto-decline overlapping pending. Audit `request.approved`, `loan.created`, `request.auto_declined`. Queue `request.approved` → borrower (+ auto-declines). |
| `decline` | P mutation | `{ requestId, reason? }` | lender | Lender check, `pending`. Audit `request.declined`. Queue `request.declined` → borrower. |
| `listMine` | P query | `{}` | borrower | `by_borrower`; batch-load tools and lenders. Includes loan status/due if approved. |
| `listIncoming` | P query | `{ status?: requestStatus }` | lender | `by_lender_status`; batch-load tools and borrowers (display name + trusted flag only). |

### loans.ts
| Function | Kind | Args | Authz | Behaviour / audit |
|---|---|---|---|---|
| `listMine` | P query | `{}` | user | `by_lender` ∪ `by_borrower` for caller; adds derived `isOverdue`. |
| `get` | P query | `{ loanId }` | participant or admin | |
| `markReturned` | P mutation | `{ loanId }` | lender or borrower | Must be `active`. Patch returned; audit `loan.returned`. Queue `loan.returned` → the other party. |

### automation.ts
| Function | Kind | Args | Authz | Behaviour |
|---|---|---|---|---|
| `listForLoan` | P query | `{ loanId }` | participant or admin | `automationLogs.by_loan`, newest first, max 20. UI renders e.g. "Reminder sent 2 days ago". Also includes the request's notification events via `automationLogs.by_request`. |

### admin.ts
| Function | Kind | Args | Authz | Behaviour |
|---|---|---|---|---|
| `listLoans` | P query | `{ status?: loanStatus }` | admin | `by_status` or full scan via `by_status` per status (two indexed reads) — never `.filter`. Batch-load borrower/lender names. |
| `listTools` | P query | `{}` | admin | `by_status` for each status; batch owners. |
| `listUsers` | P query | `{}` | admin | all users (bounded `.take(200)`), ordered by creation. |
| `listAuditLogs` | P query | `{ entityType?, entityId? }` | admin | `by_entity` when provided, else latest by creation. |

### integrations (internal)
| Function | Kind | Args | Purpose |
|---|---|---|---|
| `internal.integrations.dispatch.dispatchEvent` | I action | `{ eventId }` | Core: stub (see §5.2). Deferred: deliver. |
| `internal.integrations.dispatch.loadEvent` | I query | `{ eventId }` | Load event + minimal related fields for payload. |
| `internal.integrations.dispatch.recordAttempt` | I mutation | `{ eventId, outcome, error?, counted }` | Update outbox + automationLogs + audit. `counted: false` means no request was made, so `attempts` isn't incremented. |
| `internal.integrations.overdue.listOverdue` | I query | `{ today }` | Used by HTTP endpoint. |
| `internal.integrations.reminders.record` | I mutation | `{ loanId, reminderDate, idempotencyKey, status }` | Idempotent write-back. |
| `internal.integrations.events.recordStatus` | I mutation | `{ eventId?, kind, status, idempotencyKey, detail? }` | Idempotent status/failure recording. |

### seed.ts
| Function | Kind | Purpose |
|---|---|---|
| `internal.seed.run` | I mutation `{ ownerClerkUserId?: string }` | Insert demo data (see §18). Idempotent: does nothing if the seed users already exist (lookup via `by_clerkUserId`). Internal functions can be run from the CLI and the dashboard: `npx convex run seed:run '{}'`. |
| `internal.seed.makeAdmin` | I mutation `{ clerkUserId }` | Promote a user by Clerk id (alternative admin bootstrap). |

---

## 13. HTTP endpoints

Base URL: `https://<deployment>.convex.site`. All endpoints require the HMAC headers in §14. All responses are JSON. Errors: `401 { "error": "unauthorized" }` (bad/missing/expired signature), `400 { "error": "invalid_request", "detail": "..." }`, `404`, `409` only for conflicting idempotency reuse with different content (optional), `500`.

### 13.1 `GET /integrations/loans/overdue`
- Request: no body. Headers signed over the empty string.
- Query (optional): `limit` (1–200, default 100). Query string is part of the signed path (see §14).
- Response `200`:
```json
{
  "date": "2026-12-17",
  "loans": [
    { "loanId": "jd7...", "toolName": "Cordless drill", "borrowerName": "Ada", "dueDate": "2026-12-14", "daysOverdue": 3 }
  ]
}
```
- Selection: `loans.by_status_dueDate` with `status = active` and `dueDate < today`, excluding loans whose `lastReminderDate === today`. Borrower display names batch-loaded.

### 13.2 `POST /integrations/reminders`
- Header `X-LendLoop-Idempotency-Key: reminder:{loanId}:{YYYY-MM-DD}` (required).
- Body:
```json
{ "loanId": "jd7...", "reminderDate": "2026-12-17", "status": "sent" }
```
`status` ∈ `sent | failed`.
- Behaviour: verify signature; validate body; key must equal `reminder:{loanId}:{reminderDate}` (else 400). If `automationLogs.by_idempotencyKey` has the key → `200 { "duplicate": true }`. Exception (§9.8): if the stored row is `failed` and this call reports `sent` while the loan is still active, upgrade the existing row once to `sent`, increment `reminderCount` by 1, set `lastReminderAt` and `lastReminderDate`, write a `reminder.recorded` audit row, and return `200 { "duplicate": false, "automationLogId": "..." }`. It stays one row and is counted once. Else insert automation log, and if `sent`: `reminderCount + 1`, `lastReminderAt = now`, `lastReminderDate = reminderDate`; audit `reminder.recorded` (actor integration). → `200 { "duplicate": false, "automationLogId": "..." }`.
- Unknown loan → 404. Loan not active → still recorded as `skipped` and returns 200 (so retries don't loop), with `{ "skipped": true }`.

### 13.3 `POST /integrations/events/status`
- Header idempotency key required.
- Body:
```json
{ "eventId": "k17...", "kind": "request_notification", "status": "sent", "detail": "mock notification logged" }
```
or for failures:
```json
{ "kind": "error_report", "status": "failed", "workflow": "LendLoop – Overdue reminders", "executionId": "231", "detail": "HTTP 500 from Convex" }
```
- Behaviour: verify; idempotent insert into `automationLogs`; if `eventId` given, update `integrationEvents.status`; audit `integration.event_status_changed` or `automation.failure_recorded`. A status report that would move an event out of a final state returns `200 {ignored:true}` and writes nothing. A report of the status the event already has returns `200 {duplicate:true}` and writes nothing.

### 13.4 Common verification flow (all endpoints)
1. Read raw body with `await request.text()` (empty for GET).
2. Read the three headers; missing → 401.
3. Verify timestamp within ±300 s.
4. Compute expected signature over canonical string; constant-time compare.
5. Only then parse JSON / query params and call internal functions.
6. Log structured event (`integration.http.verified`, `integration.http.rejected` with reason code, never the signature or secret).

### 13.5 Outbound delivery policy (deferred D1)
- Attempts: up to 5, delays 0 s, 30 s, 2 min, 10 min, 30 min (scheduled with `runAfter`).
- Success: 2xx → `delivered`. 4xx except 408/429 → `failed` immediately (no retry). Others → retry.
- If `N8N_WEBHOOK_BASE_URL` is unset, `LENDLOOP_CONVEX_TO_N8N_SECRET` is unset, the two HMAC secrets are equal, or the base URL is not a valid https URL → mark `skipped` without incrementing `attempts`, log `integration.dispatch.disabled`. Write an automationLogs `skipped` row and an audit row.
- Final failure → `failed`, automationLogs `failed`, audit. Visible in admin/loan activity.

---

## 14. HMAC scheme

- **Algorithm:** HMAC-SHA256, hex-encoded lowercase, prefixed with `v1=`.
- **Secrets:** separate secret per direction.
  - `LENDLOOP_CONVEX_TO_N8N_SECRET`: Convex signs outbound webhooks; n8n verifies (stored in an n8n Crypto credential).
  - `LENDLOOP_N8N_TO_CONVEX_SECRET`: n8n signs calls to Convex HTTP endpoints; Convex verifies (Convex env var).
- **Headers (both directions):**
  - `X-LendLoop-Timestamp`: Unix time in **seconds**, integer.
  - `X-LendLoop-Idempotency-Key`: see §9.8. For GET requests, a fresh UUID or `overdue:{date}:{executionId}`.
  - `X-LendLoop-Signature`: `v1=<hex>`.
  - `Content-Type: application/json` for POST.
- **Canonical string:**
  ```
  v1\n{METHOD}\n{PATH_WITH_QUERY}\n{TIMESTAMP}\n{IDEMPOTENCY_KEY}\n{RAW_BODY}
  ```
  - `METHOD` uppercase.
  - `PATH_WITH_QUERY` is the path plus query string exactly as sent, e.g. `/integrations/loans/overdue` or `/integrations/loans/overdue?limit=50`.
  - `RAW_BODY` is the exact bytes sent as UTF-8 text; empty string for GET.
  - `\n` is a single LF.
- **Replay protection:** reject if `|now − timestamp| > 300` seconds. Combined with idempotency keys, replays inside the window cannot create duplicates.
- **Comparison:** constant time. Web Crypto has no `timingSafeEqual`; implement `constantTimeEqual(a, b)` that returns false on length mismatch and otherwise XORs every char code and checks the accumulator is zero (iterate over the longer length is not needed if lengths are equal).
- **Verification on Convex:** `convex/lib/hmac.ts` using `crypto.subtle.importKey` + `crypto.subtle.sign`.
- **Signing on Convex (deferred D1):** same helper `signRequest(...)`.
- **n8n verification (deferred D2):** Webhook node with **Raw Body** on; convert the raw binary to text; build canonical string in a Code node **without** secrets (string concatenation only) or in a Set node expression; Crypto node **Hmac SHA256** with the Crypto credential; IF node compares with the received signature. n8n expressions cannot do constant-time compare; acceptable for the take-home and noted in README (production: verify in a service with constant-time compare, or enable Code node crypto).
- **n8n signing (deferred D2):** Code/Set node builds canonical string; Crypto node Hmac with the other credential; HTTP Request sends headers.

Helper interface (core C5):
```ts
export interface SignedHeaders { timestamp: string; idempotencyKey: string; signature: string }
export function buildCanonicalString(p: { method: string; pathWithQuery: string; timestamp: string; idempotencyKey: string; rawBody: string }): string;
export function hmacSha256Hex(secret: string, message: string): Promise<string>;
export function signRequest(p: { secret: string; method: string; pathWithQuery: string; rawBody: string; idempotencyKey: string; nowSeconds?: number }): Promise<Record<string, string>>;
export function verifyRequest(p: { secret: string; method: string; url: string; rawBody: string; headers: Headers; nowSeconds?: number }): Promise<{ ok: true; idempotencyKey: string } | { ok: false; reason: "missing_headers" | "bad_timestamp" | "expired" | "bad_signature" }>;
export function constantTimeEqual(a: string, b: string): boolean;
```

Test vectors: unit tests compute expected signatures with Node's `crypto.createHmac` and compare.

---

## 15. n8n workflow designs (deferred)

Stored in `n8n/workflows/`. Names prefixed "LendLoop – ". Each workflow sets **Settings → Error workflow = LendLoop – Error handler**, timezone Africa/Lagos.

### 15.1 LendLoop – Request notification (`request-notification.json`)
1. **Webhook** — POST, path `lendloop-request-events`, Options: **Raw Body = on**, Respond: **Using 'Respond to Webhook' Node**.
2. **Code: Build canonical string** — read the raw body from binary: through `await this.helpers.getBinaryDataBuffer(0, 'data')` when n8n stores the binary data (`binary.data.id` is set), otherwise decode the base64 in `binary.data.data`; convert to utf8. There is no fallback to the parsed `body`, so a request without raw binary data gets an empty body and fails the signature check. Read headers, output `canonical`, the raw body text, received signature/timestamp/key.
3. **Crypto: HMAC** (version 2) — action Hmac, SHA256, HEX, value `{{ $json.canonical }}`, credential "LendLoop Convex→n8n HMAC".
4. **IF: signature valid** — compare `'v1=' + hmac` with received signature AND timestamp within 300 s.
   - false → **Respond 401** `{ "error": "unauthorized" }`.
   - true → continue.
5. **Code: Check duplicate** + **IF: duplicate?** — the Code node checks static workflow data `$getWorkflowStaticData('global')` for the incoming idempotency key. Duplicate → Respond 200 `{ ok: true, duplicate: true }`. The key is not stored here; a **Remember key** Code node stores it after the status callback succeeds (step 11), keeping the last 500 keys, so a delivery whose callback failed is processed again on retry.
6. **Code: Mock notify** — parse the raw body, use only recipient display name, tool name, event type and dates, and compose the message text.
7. The same node logs the message as JSON with `console.log` (the execution log is the mock notification). Optionally a Discord/Slack node later.
8. **Code/Set: Build status callback canonical** — body `{ eventId, kind: "request_notification", status: "sent" }`, key `status:{eventId}:sent`.
9. **Crypto: HMAC** (version 2) — credential "LendLoop n8n→Convex HMAC".
10. **HTTP Request: Report status to Convex** — POST `{{ $('Config').item.json.convexSiteUrl }}/integrations/events/status`; Retry On Fail: on, Max Tries 3, Wait 2000 ms; Timeout 10000 ms. Base URL from a **Config** Set node at the start (not secret) — or from a credential if preferred.
11. **Code: Remember key** stores the incoming idempotency key in static workflow data (last 500 keys), then **Respond 200** `{ ok: true }`. **Config** (Set) with `convexSiteUrl` sits before step 6.

### 15.2 LendLoop – Overdue reminders (`overdue-reminders.json`)
1. **Schedule Trigger** — Days: every 1 day, at 08:00.
2. **Config** (Code) — outputs `convexSiteUrl` and `today` (UTC date, `YYYY-MM-DD`, matching Convex).
3. **Code: Build GET canonical** — empty body, key `overdue:{today}:{{$execution.id}}`.
4. **Crypto: HMAC** (version 2, n8n→Convex credential).
5. **HTTP Request: GET overdue** — Retry On Fail 3 × 5000 ms; Include response status. **Code: Check overdue response** throws if the status is not 200, so the run fails and the error workflow runs.
6. **IF: any loans** — a 200 with no `loans` field counts as no loans. No loans → end.
7. **Split Out** — one item per loan. All loans are processed as a batch, without Loop Over Items.
8. **Mock reminder** — log message to borrower (minimal fields).
9. **Code: Build reminder canonical** — body `{ loanId, reminderDate, status: "sent" }`, key `reminder:{loanId}:{today}`.
10. **Crypto: HMAC** (version 2).
11. **HTTP Request: POST /integrations/reminders** — Retry On Fail 3 × 2000 ms; On Error: Continue (error output). Without "never error", 4xx and 5xx responses throw and are retried like network errors. After the last try, a failed write-back goes to the error output. Both the success output and the error output connect to **Code: Collect results**, which counts items with an `error` field or `statusCode >= 300` as failed.
12. **IF: any failures** → **Stop and Error** (triggers error workflow) so failures are visible.

### 15.3 LendLoop – Error handler (`error-handler.json`)
1. **Error Trigger**.
2. **Code: Summarize failure** — workflow name, execution id/url, last node, error message (truncate 200 chars).
3. **Code: Build error report canonical** + **Crypto HMAC** (version 2, n8n→Convex), key `run:{encodeURIComponent(workflow)}:{encodeURIComponent(executionId)}` (percent-encoded parts, matching `convex/lib/idempotency.ts`; see §9.8).
4. **HTTP Request: POST /integrations/events/status** with `kind: "error_report"`; Retry On Fail 3 × 5000 ms.
5. Optional: log.

### 15.4 n8n Cloud

No local n8n stack. An n8n Cloud trial exists but has no API access, so the workflow definitions are written by hand in `n8n/workflows/` and checked offline by `tests/n8nWorkflows.test.ts` (D2). In D3 they were normalised and scrubbed like a real export and guarded by `scripts/check-n8n-exports.mjs`; importing them into n8n Cloud is still open. In D4 the 5 Crypto nodes were changed to version 2, which reads the HMAC secret from a Crypto credential (Hmac Secret field); version 1 kept the secret as a node field. Credential references use the key `crypto` and a name only, with no credential id. The Convex → n8n URL is `N8N_WEBHOOK_BASE_URL`; signing secrets live in Convex env vars and n8n credentials, never in exported JSON.

## 16. Environment variables

| Variable | Where | Secret | Phase | Purpose |
|---|---|---|---|---|
| `NEXT_PUBLIC_CONVEX_URL` | Next.js (`.env.local`) | no | C1 | Convex client URL (`.convex.cloud`). |
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` | Next.js | no | C1 | Clerk. |
| `CLERK_SECRET_KEY` | Next.js server | yes | C1 | Clerk server SDK. |
| `NEXT_PUBLIC_CLERK_SIGN_IN_URL=/sign-in` etc. | Next.js | no | C1 | Optional routing. |
| `CLERK_JWT_ISSUER_DOMAIN` | Convex env | no | C2 | Clerk Frontend API URL for `auth.config.ts`. |
| `ADMIN_BOOTSTRAP_CLERK_USER_ID` | Convex env | no | C2 | Clerk user id promoted to admin on `ensureCurrent`. |
| `LENDLOOP_N8N_TO_CONVEX_SECRET` | Convex env + n8n Crypto credential | yes | C5 | Verify calls from n8n. Declared optional in `convex.config.ts`; endpoints return 503 if unset. |
| `LENDLOOP_CONVEX_TO_N8N_SECRET` | Convex env + n8n Crypto credential | yes | C5 placeholder, D1 used | Sign outbound webhooks. |
| `N8N_WEBHOOK_BASE_URL` | Convex env | no | C5 placeholder, D1 used | Public n8n Cloud URL (`https://<instance>.app.n8n.cloud`). If unset, outbound events are marked `skipped`. |
| `N8N_REQUEST_EVENTS_PATH` | Convex env | no | C5 placeholder | Default `/webhook/lendloop-request-events`. |
| `GENERIC_TIMEZONE` | n8n Cloud workflow settings | no | D2 | Africa/Lagos, set per workflow (instance env is managed by n8n Cloud). |

Files: `.env.example` (Next.js), `.env.convex.example` (names + placeholder values and the `npx convex env set` commands). Generate secrets with `openssl rand -hex 32`.

---

## 17. UI pages, components and design direction

**Design direction:** clean and minimal. White/neutral background, one accent colour (a calm green), generous whitespace, `max-w-5xl` container, card grid for tools, subtle borders instead of shadows, clear status badges, system/Inter font, accessible contrast, mobile-first responsive. shadcn/ui primitives: Button, Card, Badge, Input, Textarea, Select, Dialog, Tabs, Table, DropdownMenu, AlertDialog, Sonner toasts, Skeleton.

| Route | Access | Content |
|---|---|---|
| `/` | public | Header with LendLoop wordmark; hero with **LendLoop** and tagline "Borrow what you need. Lend what you don't."; read-only grid of available tools showing **name and category only**; **"Sign in to lend or borrow"** button (Clerk `SignInButton` modal or link to `/sign-in`). Signed-in visitors see "Go to dashboard" instead. |
| `/sign-in`, `/sign-up` | public | Clerk components. |
| `/dashboard` | signed-in | All tools with availability badge (Available / On loan), category filter (chips or select, from `TOOL_CATEGORIES`), "Request to borrow" action opening `BorrowRequestDialog` (date range + optional message). Own tools show "Yours" and no request button. Trusted lender badge next to owner name. |
| `/dashboard/listings` | signed-in | **My listings**: own tools, status, edit, delete (confirm dialog), "List a tool" button. |
| `/dashboard/listings/new` | signed-in | Tool form: name, category, condition, description. |
| `/dashboard/listings/[toolId]/edit` | owner | Same form prefilled. |
| `/dashboard/requests` | signed-in | **My requests**: tool, lender, dates, status badge, cancel (pending), loan info + "Mark returned" for active loans, link to loan detail. |
| `/dashboard/incoming` | signed-in | **Incoming requests**: requests on own tools, borrower name, dates, Approve / Decline for pending; active loans on own tools with "Mark returned". |
| `/dashboard/loans/[loanId]` | participant/admin | Loan detail and **Automation activity** timeline ("Notification sent 3 days ago", "Reminder sent 2 days ago"). Empty state: "No automation activity yet." |
| `/admin/loans` | admin | All loans table with status, overdue flag, parties, dates. |
| `/admin/listings` | admin | All listings with "Remove" (any owner). |
| `/admin/users` | admin | Users with role, trusted toggle. |

Components: `EnsureUser` (runs `users.ensureCurrent` once when Convex auth is ready), `SiteHeader` (nav + Clerk `UserButton`, Admin link only if `me.role === "admin"`), `AvailabilityBadge`, `RequestStatusBadge`, `CategoryFilter`, `ToolCard`, `ToolForm`, `BorrowRequestDialog`, `AutomationActivity`.

Errors: mutations throw `ConvexError`; `lib/errors.ts` maps `code` to a message shown in a toast. Loading: skeletons. Empty states for each list.

---

## 18. Seed data and admin bootstrap

- **Seed (`internal.seed.run`)**: creates 4 demo users with fake Clerk ids (`seed_ada`, `seed_tunde`, `seed_bola`, `seed_admin` with role admin), ~10 tools across categories and conditions, a few pending/approved/declined requests, one active loan due in the past (overdue), one returned loan, and automation logs for the bonus display ("Reminder sent …"). Idempotent. Demo users cannot sign in, so their tools appear in lists but belong to nobody who can log in. To give the signed-in tester data to act on, the seed accepts an optional `ownerClerkUserId` and, if that real user row exists, assigns some demo tools and requests to it. Real signed-in users create their own rows through `ensureCurrent`.
- **Admin bootstrap:** set `npx convex env set ADMIN_BOOTSTRAP_CLERK_USER_ID user_xxx` (find the id in the Clerk dashboard). On next `ensureCurrent` that user becomes admin (audited). Alternative: `npx convex run seed:makeAdmin '{"clerkUserId":"user_xxx"}'`. Never expose a public "make me admin" mutation.

---

## 19. Testing strategy

**Automated (vitest + convex-test):**
- `hmac.test.ts`: known-answer signature vs Node `crypto`; valid verify; tampered body/path/method/key → `bad_signature`; expired/future timestamp → `expired`; missing headers; constantTimeEqual correctness.
- `users.test.ts`: ensureCurrent creates user role; bootstrap admin; cannot set role via args; only admin toggles trusted.
- `tools.test.ts`: public list returns only name/category and only available tools; create requires auth; update/delete by non-owner → FORBIDDEN; admin remove works for admin only, not for user; cannot remove tool with active loan.
- `borrowRequests.test.ts`: validations (own tool, dates, duplicate pending); approve/decline only by lender; cancel only by borrower; overlap auto-decline; outbox event rows created at each transition.
- `loans.test.ts`: markReturned by lender and borrower, forbidden for others; state checks.
- `audit.test.ts`: every state-changing mutation adds an audit row with actor, action, before/after.
- `http.test.ts`: endpoints reject unsigned/invalid/expired; overdue returns only overdue active loans with minimal fields; reminder write-back idempotent (second call duplicate, count unchanged); event status idempotent.
- `dispatch.test.ts`: stub leaves events pending and does not throw.

**Manual end-to-end script (core), documented in README:**
1. Signed-out: `/` shows name, tagline, available tools (name + category), sign-in button.
2. Sign in as user A → redirected/able to open dashboard; user row created.
3. A lists a tool; appears in My listings and dashboard.
4. Sign in as user B in another browser profile; request A's tool for a date range; appears in B's My requests and A's Incoming requests.
5. A approves; loan active; tool shows On loan.
6. B tries to approve own request via UI — not shown; direct call rejected (covered by tests).
7. Mark returned by either party; tool available again.
8. Promote A? No — promote an admin via bootstrap; admin views all loans, removes B's listing, marks A trusted.
9. Check `auditLogs` in the Convex dashboard for each action.
10. HTTP seams: `node scripts/sign-request.mjs GET /integrations/loans/overdue` prints curl with headers; run it; repeat reminder POST twice and confirm duplicate.

**Deferred E2E:** trigger request, see n8n execution and delivered status; run overdue workflow manually; replay write-back; force failure (stop Convex URL) and see error workflow record.

---

## 20. README outline and production-readiness note

**README.md outline:**
1. LendLoop + tagline; one-paragraph overview.
2. Features (public page, member features, admin, automation).
3. Tech stack with pinned versions.
4. Architecture (component diagram, short explanation; request lifecycle).
5. Getting started: prerequisites (Node 20.9+, npm; an n8n Cloud account for the n8n phases), `npm install`, Convex setup (`npx convex dev`), Clerk setup (create app, activate Convex integration, keys), env files, run `npm run dev`.
6. Environment variables table.
7. Seed data and admin bootstrap.
8. Roles and permissions (matrix summary).
9. n8n automation (deferred section: n8n Cloud setup, credentials, import workflows, publish, exports) — placeholder text in core: "n8n workflows are added in a later phase."
10. Integration security: HMAC scheme, headers, replay window, idempotency.
11. Security and data-minimization decisions.
12. Audit log and logging.
13. Testing (`npm run test`, typecheck, lint) and manual test script.
14. Production readiness (link to docs/PRODUCTION.md).
15. Project structure.

**docs/PRODUCTION.md contents:** separate Convex prod deployment and Clerk prod instance; Clerk webhooks (svix) to sync user deletion/profile changes; real notification channels (email via provider) with unsubscribe; secret rotation with dual-secret verification window; constant-time comparison in n8n via Code node crypto or a verification service; n8n Cloud plan limits and execution retention, backups of workflow exports; rate limiting on HTTP endpoints; monitoring/alerting (Convex logs, n8n error workflow to Slack/email), log retention; pagination for large lists; time zones per user instead of UTC days; data retention policy for audit/automation logs; CI running typecheck, lint, tests; Content Security Policy headers.

---

## 21. Risks, open questions and chosen defaults

| # | Question / risk | Decision |
|---|---|---|
| 1 | Where to store roles | Convex `users` table; upsert on first authenticated load. Clerk metadata not used for authz. |
| 2 | User sync method | Client-triggered `users.ensureCurrent` (no webhook needed). |
| 3 | Delete semantics | Soft delete (`status = "removed"`) for owner delete and admin remove, to keep loan history. |
| 4 | Who marks returned | Lender or borrower of the loan. |
| 5 | Availability | Derived from active loans; overlapping approved loans are not allowed. Pending requests do not reserve a tool. |
| 6 | Dates / overdue definition | `YYYY-MM-DD` UTC; overdue = active and `dueDate < today UTC`; max 30 days per loan. |
| 7 | Cancelling requests | Borrowers can cancel their own pending request (a status change that triggers notification). |
| 8 | Notification recipients | created → lender; approved/declined/auto-declined → borrower; cancelled → lender; returned → the other party. |
| 9 | Notification channel | Logged mock notification in n8n. |
| 10 | n8n hosting | n8n Cloud, public https URL. |
| 11 | HMAC secrets | Two directional secrets. |
| 12 | n8n HMAC implementation | Crypto node with Crypto credentials (no Code node module enablement, no `$env`). |
| 13 | Outbox delivery in core | Stub leaves events `pending`; D1 adds a sweep/dispatch. |
| 14 | TypeScript version | 5.9.3 because eslint-config-next caps at < 6.1. |
| 15 | Docker availability on the build machine | Not needed: n8n runs on n8n Cloud. |
| 16 | Clerk/Convex accounts | Needed to run the app end to end. If unavailable to the implementer, rely on convex-test and `next build` with placeholder public env, and report what was not verified. |
| 17 | `shared/` import from convex | If bundling fails, move to `convex/shared/`. |

---

## 22. Implementation phases

General rules for every phase:
- Follow §4 engineering standards and docs/WORKFLOW.md.
- Leave changes uncommitted and stop after the phase with a report.
- Every phase runs, and reports results of: `npm run typecheck`, `npm run lint`, `npm run test`, `npm run build` (build may need placeholder `NEXT_PUBLIC_*` env values).
- Every phase's acceptance criteria include the **standards check**: SOLID/DRY respected, reads use `withIndex`, no N+1, constants from `shared/constants.ts`, structured logging only, audit rows for new state-changing mutations, no secrets, no attribution.

### Core phases (now)

#### C1 — Scaffold, shared constants, logging, providers
**Scope:** Create the Next.js app with TypeScript, Tailwind, ESLint, shadcn/ui base; install pinned deps; add `shared/constants.ts`, derived validators, logger, error helpers; wire Clerk + Convex providers and `proxy.ts`; env examples; vitest config.
**Files:** `package.json`, `package-lock.json`, `tsconfig.json`, `next.config.ts`, `eslint.config.mjs`, `postcss.config.mjs`, `components.json`, `app/layout.tsx`, `app/globals.css`, `app/page.tsx` (placeholder), `proxy.ts`, `components/ConvexClientProvider.tsx`, `components/ui/*`, `lib/utils.ts`, `shared/constants.ts`, `convex/lib/validators.ts`, `convex/lib/logger.ts`, `convex/lib/errors.ts`, `vitest.config.ts`, `.env.example`, `.env.convex.example`. Keep existing `README.md`, `docs/`.
**Acceptance:**
- Exact pinned versions from §3.1; lockfile committed-ready.
- `shared/constants.ts` contains all datasets in §8; validators derived, not hand-copied.
- Providers nested ClerkProvider → ConvexClientProvider with `ConvexProviderWithClerk`.
- `.env.example` lists Next.js vars with placeholders; `.env.convex.example` lists Convex vars incl. integration placeholders.
- Standards check passes.
**Reviewer verifies:**
```bash
npm ci && npm run typecheck && npm run lint && npm run test && npm run build
cat package.json | rg '"(next|convex|@clerk/nextjs|typescript|vitest)"'
rg -n "ConvexProviderWithClerk" components/ConvexClientProvider.tsx
git status --short --ignored | rg '\.env'   # only *.example tracked
```

#### C2 — Convex schema, users, roles, authz helpers, audit log, seed
**Scope:** Full schema (§9) for all tables including integration tables; `auth.config.ts`, `convex.config.ts`; users functions; authz, audit, loaders helpers; admin trusted-lender and admin user list; seed and admin bootstrap.
**Files:** `convex/schema.ts`, `convex/auth.config.ts`, `convex/convex.config.ts`, `convex/users.ts`, `convex/admin.ts` (users part), `convex/seed.ts`, `convex/lib/authz.ts`, `convex/lib/audit.ts`, `convex/lib/loaders.ts`, `tests/helpers.ts`, `tests/users.test.ts`, `tests/audit.test.ts`, `components/EnsureUser.tsx`.
**Acceptance:**
- All tables and indexes from §9 defined.
- `ensureCurrent`, `me`, `adminSetTrustedLender`, `admin.listUsers`, seed, makeAdmin implemented with authz per §12.
- Every mutation writes audit rows via `recordAudit`; audit table never modified.
- Bootstrap admin via env var works and is audited.
- Tests for users/roles/audit pass. Standards check passes.
**Reviewer verifies:**
```bash
npx convex dev --once   # only if a Convex login exists; otherwise skip and note
npm run typecheck && npm run lint && npm run test
rg -n "\.index\(" convex/schema.ts
rg -n "\.filter\(" convex --glob '!_generated'
rg -n "recordAudit" convex
```

#### C3 — Tools, borrow requests, loans: backend + RBAC + outbox trigger points
**Scope:** All tools/borrowRequests/loans/admin queries and mutations (§12), state machines (§10), batch loading, outbox rows + scheduling of the dispatch stub via `AutomationDispatcher`, automation activity query.
**Files:** `convex/tools.ts`, `convex/borrowRequests.ts`, `convex/loans.ts`, `convex/admin.ts`, `convex/automation.ts`, `convex/lib/automation.ts`, `convex/integrations/dispatch.ts` (stub), `convex/lib/dates.ts`, `tests/tools.test.ts`, `tests/borrowRequests.test.ts`, `tests/loans.test.ts`, `tests/dispatch.test.ts`.
**Acceptance:**
- All functions in §12 implemented with listed args and authz; direct calls by unauthorized identities rejected in tests.
- Public query returns only `_id, name, category` of available, not-on-loan tools.
- Approve creates loan, enforces overlap rules, auto-declines overlapping pending.
- Each request status change and loan return inserts an `integrationEvents` row and schedules `internal.integrations.dispatch.dispatchEvent`; stub has `TODO(n8n)[D1]` comment.
- Audit for every state change. No N+1 (batch loaders used). Standards check passes.
**Reviewer verifies:**
```bash
npm run typecheck && npm run lint && npm run test
rg -n "TODO\(n8n\)" convex
rg -n "scheduler.runAfter" convex
rg -n "\.filter\(" convex --glob '!_generated'
rg -n "for .*await ctx.db.get" convex   # inspect loops for per-item loads
```

#### C4 — UI: public page, member views, admin views
**Scope:** All pages/components in §17 except automation activity timeline (C5). Clean minimal design.
**Files:** `app/page.tsx`, `app/sign-in/**`, `app/sign-up/**`, `app/dashboard/**`, `app/admin/**`, `components/SiteHeader.tsx`, `components/tools/*`, `components/requests/*`, `components/loans/*` (except AutomationActivity), `components/admin/*`, `lib/errors.ts`, additional `components/ui/*`.
**Acceptance:**
- PUB-1..4, AUTH-1..9 visible; admin pages for RBAC-2..4.
- Category lists and labels rendered from `TOOL_CATEGORIES`; badges from status constants.
- Errors surfaced as toasts; loading and empty states present; responsive.
- UI guards are cosmetic only; server enforcement from C3 unchanged.
- Standards check passes.
**Reviewer verifies:**
```bash
npm run typecheck && npm run lint && npm run test && npm run build
npm run dev   # manual walkthrough of §19 if Clerk/Convex credentials exist
rg -n "Power tools|Camping" app components   # expect none; labels come from constants
```

#### C5 — Integration seams: HMAC helper, HTTP endpoints, automation log, activity UI
**Scope:** Full HMAC helper + tests; HTTP routes with verification; overdue query, idempotent reminder write-back, idempotent event status; `scripts/sign-request.mjs`; AutomationActivity component on loan detail; dispatch stub finalized.
**Files:** `convex/lib/hmac.ts`, `convex/http.ts`, `convex/integrations/httpOverdue.ts`, `convex/integrations/httpReminders.ts`, `convex/integrations/httpEventStatus.ts`, `convex/integrations/dispatch.ts`, `scripts/sign-request.mjs`, `tests/hmac.test.ts`, `tests/http.test.ts`, `components/loans/AutomationActivity.tsx`, `app/dashboard/loans/[loanId]/page.tsx`, `.env.convex.example`.
**Acceptance:**
- Helper matches §14 interface and canonical string; constant-time compare.
- Endpoints behave as §13, reject unsigned/invalid/expired requests with 401, idempotent write-backs.
- Write-backs write automationLogs and audit rows.
- Loan detail shows activity like "Reminder sent 2 days ago".
- `TODO(n8n)` comments present at outbound seam.
- Standards check passes.
**Reviewer verifies:**
```bash
npm run typecheck && npm run lint && npm run test && npm run build
npx vitest run tests/hmac.test.ts tests/http.test.ts
rg -n "TODO\(n8n\)" convex
```

#### C6 — Core documentation and hardening
**Scope:** README (minus n8n details, with a short "coming later" note), docs/PRODUCTION.md, manual test script, final standards sweep, dependency/security check.
**Files:** `README.md`, `docs/PRODUCTION.md`, small fixes anywhere.
**Acceptance:**
- README sections 1–8, 10–15 of §20 complete; n8n section marked as pending.
- Production note covers §20.
- All checks green; standards greps clean; no secrets.
**Reviewer verifies:**
```bash
npm run typecheck && npm run lint && npm run test && npm run build
rg -n -i "secret|key" --glob '!package-lock.json' . | rg -v 'example|PLAN|README|PRODUCTION|process.env|env\.'
```

### Deferred n8n phases (later)

#### D1 — Outbound signed delivery + n8n local stack
**Scope:** Replace dispatch stub with signed POST to n8n Cloud, retries/backoff (§13.5), status updates. (n8n Cloud replaces the local stack originally planned, so there is no docker-compose.)
**Files:** `convex/integrations/dispatch.ts`, `convex/lib/delivery.ts`, `tests/dispatch.test.ts`, `.env.convex.example`.
**Acceptance:** events delivered/failed/skipped correctly; signatures verifiable with helper; retries scheduled; secrets only via env. Standards check passes.
**Reviewer verifies:** `npm run test`; `rg -n "TODO\(n8n\)\[D1\]" convex` shows resolved items.

#### D2 — n8n workflows
**Scope:** Build the three workflows in §15 in n8n, configure credentials, set error workflow, test runs.
**Files:** n8n instance configuration; notes in README draft.
**Status (offline):** there is now an n8n Cloud trial, but the trial has no API access, so the three workflows are written as importable JSON in `n8n/workflows/` (`request-notification.json`, `overdue-reminders.json`, `error-handler.json`). Credentials are referenced by name only, the Convex site URL is the placeholder `https://your-deployment.convex.site`, and the error workflow is selected after import because its reference is an instance id. `tests/n8nWorkflows.test.ts` parses the files, checks their structure, checks that no secrets or ids are present, runs the Code nodes with stand-ins for the n8n globals, and checks that the signatures they produce verify with `convex/lib/hmac.ts` in both directions. Importing through the n8n UI, creating and selecting the credentials, linking the error workflow and the live runs (N8N-1..9 demonstrated on the instance) are still open.
**Acceptance:** N8N-1..9 demonstrated: signed verification both ways, mock notifications, daily overdue fetch + reminder + idempotent write-back, retries, error workflow records failures in Convex.
**Reviewer verifies:** execution logs / Convex `automationLogs` and `integrationEvents` states; replay tests.

#### D3 — Exports, README n8n sections, final E2E
**Status (offline):** the workflows have not been imported into n8n Cloud, so there is no real export. The hand-written files in `n8n/workflows/` were normalised and scrubbed the way an export would be (the empty `pinData` removed; checked for secrets, ids and instance data) and say so in the README. `scripts/check-n8n-exports.mjs` (`npm run check:n8n`) rejects secrets, credential ids, workflow, webhook and version ids, URLs other than the placeholder, pinData, static data and other identifying data; `tests/checkN8nExports.test.ts` covers it with failing fixtures. There is no CI setup in the repository, so the checker is an npm script only. The README has the n8n UI setup steps and splits the end-to-end checks into offline checks and a manual live checklist, which has not been run. Credential names are kept, because the setup steps and the checker rely on them; only credential ids are removed.
**Scope:** Export workflows to `n8n/workflows/`, scrub credential ids/names and any secrets, `scripts/check-n8n-exports.mjs`, README n8n Cloud setup/architecture, production note n8n items, full E2E.
**Files:** `n8n/workflows/*.json`, `scripts/check-n8n-exports.mjs`, `README.md`, `docs/PRODUCTION.md`.
**Acceptance:** DEL-2, DEL-3, DEL-4 complete; export scan finds no secrets. Standards check passes.
**Reviewer verifies:** `node scripts/check-n8n-exports.mjs`; `rg -n -i "secret|token|password" n8n/workflows`.
