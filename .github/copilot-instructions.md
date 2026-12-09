# Instructions for GitHub Copilot cloud agent

## Mandatory onboarding

Before planning or editing:
1. Read the root `AGENTS.md` completely. Its security, product, Discord, Lovable, and production-safety rules are mandatory. Also read any nearer `AGENTS.md` files in directories you touch.
2. Read `README.md`, `DECISIONS.md`, and `FWU_V3_V4_MASTER_TRACKER.md`. Read the relevant sections of `docs/V2_COMPLETUDE.md`, `docs/AUDIT_MISSION_2026-12-05.md`, `docs/FEUILLE_DE_ROUTE.md`, `docs/FWU_ULTIMATE_BACKLOG.md`, and the applicable module documentation before changing that area.
3. Inspect the current source, tests, package scripts, migrations, and relevant GitHub Actions workflow. Documentation is context, not proof that a feature currently works.
4. Check the current base branch commit and open pull requests before starting. Avoid duplicating, contradicting, or overwriting work already proposed in an open PR. Do not assume an unmerged PR is part of `main`.

## Understanding this repository

- FWU is a mature Discord ecosystem plus a web dashboard/owner console. The web application is React + TypeScript + TanStack Start/Vite; the bot runtime is Node.js ESM in `bot/`, using discord.js. Supabase/PostgreSQL migrations are under `supabase/migrations/`; persistent local bot data includes SQLite under the configured data directory.
- Node.js 24 or newer is required. Respect both root and `bot/package.json` scripts and lockfiles.
- The repository contains a catalogue of application profiles in `src/lib/bot-profiles.ts`. A profile being registered or marked active in a catalogue does not, by itself, prove that its Discord application, token, process, guild installation, or runtime is actually operational. Verify the relevant evidence and report uncertainty.
- The current code, tests, newest applicable OWNER decisions, and actual deployment evidence take precedence over old snapshots or historical plans. The dated audits and older roadmap documents can be stale.
- Keep the existing product and validated functionality. This is a progressive improvement/refactor project, not a rewrite or a feature-removal exercise.

## Resolving conflicting information

Use this order:
1. `AGENTS.md` for mandatory engineering and safety constraints.
2. The latest applicable OWNER decision in `DECISIONS.md` for product behavior and permissions.
3. Current implementation and tests for what the code actually does.
4. The current master tracker for reported delivery status, after checking its synchronization date.
5. Dated audits, roadmaps, handoffs, and historical documents as supporting context only.

If these sources conflict, do not silently choose, invent a reconciliation, or implement a product/permission change. Explain the conflict with file paths and ask for OWNER direction when a product decision is required.

## Work method

- Work autonomously on ordinary, reversible code, tests, refactors, documentation, and compatible dependency updates.
- Take one coherent, reviewable task at a time. Prefer a small set of related files and a focused pull request over broad, speculative rewrites.
- Before a significant change, state the problem, inspected evidence, proposed approach, risks, and acceptance criteria. For a narrow fix, keep this brief.
- Create/use a dedicated branch and open a pull request. Never push directly to `main`, merge your own PR, force-push, or rewrite published history.
- Do not start overlapping tasks that modify the same subsystem at once. Check existing branches and pull requests first.
- Keep output efficient: no huge reports, repeated file dumps, or generated documentation without a clear maintenance purpose. Summarize findings, changed files, validation, and remaining risks.
- Do not claim a task is complete merely because code was written. Separate automated test results from manual Discord/staging validation.

## Security and production boundaries

- Never access, request, print, commit, or copy production tokens, passwords, API keys, session secrets, database URLs, or private member data.
- Never use production credentials or production Discord servers for tests. Use mocks, isolated test databases, and a separately configured staging Discord application/server.
- Never deploy, access the Oracle/VPS, restart PM2, change Render or Supabase production settings, apply remote migrations, activate a Discord application/server, alter live roles/permissions, or perform destructive data operations.
- Never weaken OWNER-only checks, hierarchy, quotas, per-guild isolation, signature verification, role-grant guards, or fail-closed behavior to make tests pass.
- Preserve the configured OWNER identity. Treat guild ownership, Administrator, SYS+, and ADMIN+ as distinct from the configured FWU OWNER unless the current OWNER decisions explicitly state otherwise.
- Do not add a capability that sends outbound messages, contacts users, changes balances, assigns roles, sanctions users, or performs other live actions without an applicable approved specification and permission checks.
- No secret values in logs, test output, artifacts, examples, or PR descriptions. Redact sensitive identifiers where appropriate.

## Required validation

Use the repository's own scripts and current CI as the source of truth. At minimum, select the relevant checks for each change and, for broad changes, run the full quality gate:
- Install dependencies with `npm ci` and `npm ci --prefix bot` when needed.
- Ensure the test PostgreSQL environment matches CI (PostgreSQL 16 and `SHARED_DATABASE_URL_TEST`) before interpreting database-dependent bot test results. A missing database is not a passing test.
- `npm --prefix bot test`
- `npm --prefix bot run audit:commands`
- `npm --prefix bot run audit:replies`
- `npm --prefix bot run smoke`
- `npx vitest run`
- `npx tsc --noEmit`
- `npx eslint .`
- `npm run build`
- `python3 -m unittest discover -s scripts -p "test_*.py"`
- Run packaging, shell syntax, ShellCheck, and archive-integrity checks when relevant.

The GitHub Actions workflows in `.github/workflows/` define the authoritative CI jobs. Do not report skipped, blocked, or unexecuted tests as passing. Add focused regression tests for bug fixes and security boundaries. For Discord-dependent behavior, include an explicit staging test plan.

## Pull request standard

Every PR should include:
- The user-visible problem and why the change is needed.
- The exact scope and important files changed.
- Security, permission, data, migration, and compatibility considerations.
- Exact validation commands and truthful outcomes (passed / failed / skipped / not run).
- Manual staging checks still required.
- Any follow-up work that is intentionally out of scope.

Keep PRs narrow, reversible, and easy for the OWNER to review.