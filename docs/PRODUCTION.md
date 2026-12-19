# Production readiness

LendLoop is a take-home build. This note lists what I would change before running it for real users, roughly in order of importance.

## Deployments and configuration

- **Separate environments.** Use a Convex production deployment and a Clerk production instance, separate from development. Production Clerk instances need their own domain and DNS records, and the production Frontend API URL goes into `CLERK_JWT_ISSUER_DOMAIN` on the production deployment.
- **Secrets.** Keep secrets in the hosting provider and Convex environment settings only. Generate HMAC secrets with `openssl rand -hex 32` and keep the two directions different.
- **CI.** Run `npm run typecheck`, `npm run lint`, `npm run test`, `npm run check:n8n` and `npm run build` on every pull request, plus `npm audit` for dependency vulnerabilities.

## Authentication and users

- **Clerk webhooks.** Today user rows are created and synced by `users.ensureCurrent` when a user loads the app. Add a Clerk webhook endpoint (verified with svix signatures) so profile changes and account deletions reach Convex promptly, and decide what happens to a deleted user's listings and loans.
- **Admin management.** Admin bootstrap relies on an environment variable or the internal `seed.makeAdmin` mutation. Add an audited admin UI for granting and revoking the admin role, with a guard that prevents removing the last admin.

## Integration security

- **Secret rotation.** Support a rotation window in which both the old and new secret verify, so n8n and Convex can be updated without downtime. Remove the old secret after the window.
- **Constant-time comparison on the n8n side.** When n8n verifies outbound webhooks, its built-in nodes cannot compare signatures in constant time. Verify in a Code node with crypto enabled, or in a small verification service.
- **Rate limiting.** Add rate limits on the HTTP endpoints, for example with the Convex rate limiter component or a platform firewall, so a leaked or guessed signature window cannot be abused for load.
- **Delivery reliability.** Implement the outbound dispatch with the planned retry schedule, record final failures, and alert on events stuck in `pending`.

## n8n hosting

- Stay on n8n Cloud, which manages the database, scaling and storage. If self-hosting is ever needed, run n8n on Postgres with queue mode and persistent volumes.
- n8n Cloud already provides a stable https URL. Review the plan's execution limits and retention.
- Keep workflow exports in version control as a backup, and run `npm run check:n8n` before committing them.
- Keep the Crypto nodes on version 2, which takes the HMAC secret from a Crypto credential (Hmac Secret field). Version 1 stores the secret in the node itself, so `npm run check:n8n` rejects it.
- Export workflows from n8n and commit the scrubbed export once they have been imported and tested, so the repository matches what runs.

## Notifications

- Send real notifications (for example email through a provider) with an unsubscribe option, instead of mock logging.
- Store notification preferences per user.

## Data and scale

- **Pagination.** Lists are capped (50 rows for member lists, 200 for admin lists) with no "load more". Add cursor pagination for large datasets, and lift the overdue endpoint's 10-page scan cap or move the "already reminded today" check into the index.
- **Time zones.** Dates are UTC calendar days for everyone. Store and display dates in each user's time zone.
- **Retention.** Define how long `auditLogs`, `automationLogs` and delivered `integrationEvents` are kept, and archive or delete older rows on a schedule. Audit rows are append-only by design, so retention should be an explicit, audited process.

## Observability

- Ship Convex logs to a monitoring service and alert on error rates, rejected integration signatures and failed deliveries.
- Send the n8n error workflow to Slack or email.
- Set a log retention period.

## Web security

- Add Content Security Policy headers, plus the usual security headers (`Referrer-Policy`, `X-Content-Type-Options`, `frame-ancestors`).
- Review Clerk's allowed origins and redirect URLs for the production domain.
