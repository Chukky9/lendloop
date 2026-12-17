# Working rules for the implementing engineer

These rules apply to every implementation phase of LendLoop.

1. **Work only in `/workspace/lendloop`.** Do not create, modify or delete files outside this directory (temporary research notes excepted, but nothing outside the repo is part of a phase).
2. **Never run `git commit`, `git push`, or create pull requests.** Leave all changes uncommitted in the working tree. The reviewer commits and pushes after the phase passes review. Read-only git commands (`git status`, `git diff`) are fine.
3. **Never add AI attribution anywhere**: no tool or assistant names, no "Generated with" lines, no co-author trailers, no watermarks in code, comments, docs, commit messages, workflow JSON or UI text.
4. **Never commit or write secrets.** Real keys, tokens and shared secrets go only in untracked local files (`.env.local`, `n8n/.env`, Convex deployment env). Tracked files contain only `.env.example` templates with placeholder values. Before reporting a phase, check `git status --ignored` and grep the tree for anything that looks like a real key.
5. **Follow `docs/PLAN.md`.** It is the source of truth for design decisions. If something in the plan turns out to be impossible or wrong, implement the closest safe alternative and explain the deviation in the phase report.
6. **After each phase, stop and report.** The report lists: the phase number, files added or changed, commands run and their results (typecheck, lint, tests, build), any deviations from the plan, and anything that could not be verified (for example because Docker, Clerk keys or a Convex account were unavailable). Then wait for the review. Do not start the next phase until told to.

## Phases

- Implement only the **core phases C1–C6** in `docs/PLAN.md` §22 unless told otherwise. The **deferred n8n phases D1–D3** wait until an n8n instance is available.
- In core phases, build the n8n integration seams exactly as §5.2 describes, and keep the `TODO(n8n)` comments.

## Engineering standards

Every phase must meet the standards in `docs/PLAN.md` §4:

- SOLID and DRY.
- Proper Convex indexes: every query uses `withIndex`, with no unindexed `filter` scans.
- No N+1 queries: use batch lookups, and denormalize only where it is justified.
- One source of truth for datasets: categories, roles, statuses and similar values are defined once in `shared/constants.ts`, and validators are derived from them.
- Structured logging through the logger helper.
- An append-only audit log written for every state-changing mutation, recording actor, action, entity, before/after and timestamp.

Include the results of the standards greps listed in §4 in each phase report.
