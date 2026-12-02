---
name: vouchington-local-dev
description: Initialize, run, inspect, and recover the Voucha local stack (Docker, Next.js, Cloudflare Worker, workers, db) as herdr tabs. Use when starting the site locally, a local service is down or stale, or before local browser QA.
user-invocable: true
---

# Local Dev

Use this skill for full-site local validation. It complements the command reference in
[local-development index](../../../docs/development/local-development/README.md).

## Setup

Start from the current worktree root.

```bash
./dev/initialize web
source .env
```

Pick the init mode by what the work needs:

- `monorepo`: deps and pinned tooling for lint and unit tests; no Docker or DB.
- `backend`: adds the Valkey container, DB, migrations and `.env` for DB/Valkey-backed tests.
- `web` (default): the full stack, required for `./dev/servers`, browser QA and Playwright.

`web` assigns worktree ports, creates `.env`, starts the worktree Valkey container, prepares
PostgreSQL, runs migrations, and clears stale Next.js/Wrangler runtime output. When the worktree
database or Valkey is stale, follow
[Initialization modes](../../../docs/development/local-development/reference-initialization-modes.md).

If setup fails because Docker, PostgreSQL, host auth, browser permissions, or local sockets are
outside the agent sandbox, retry the exact command outside the sandbox before calling it blocked.
Confirm local state with:

```bash
./dev/status
```

## Start Services

Servers run as herdr tabs, so start them from a herdr pane (the launcher fails outside herdr).
Never run them from the main checkout: `./dev/servers` refuses there. Create a herdr worktree and
run both commands in it:

```bash
herdr worktree create --workspace <primary workspace id> --branch <name> --base origin/main --label <label> --no-focus
./dev/initialize web   # in the new worktree
```

Then start the servers:

```bash
./dev/servers
```

This adds one tab per server (`nextjs`, `backend`, `worker`, `cloudflare`, `lambdas`) to this
worktree's herdr workspace and creates no other tabs. It does not move focus; pass `--focus` to
focus the first tab and `-v` for info-level server logs. Rerun it to recover: it keeps live
servers, recreates missing tabs, and reruns only servers whose pane is back at its shell.

herdr talks to its socket, which the agent sandbox blocks ("Operation not permitted"): run
`./dev/servers` and every `herdr` command outside the sandbox. The launcher records its tabs in
`.local/dev-servers/herdr.json`.

Read a server's output with `herdr pane read`. Find pane ids with
`herdr tab list --workspace "$HERDR_WORKSPACE_ID"` or the `panes` map in the state file:

```bash
herdr pane read <pane> --source recent-unwrapped --lines 200
```

Source `.env`, then open the Cloudflare Worker URL printed by `./dev/servers`. For browser-grade
validation, that URL must be `https://localhost:$WORKER_PORT`. If it prints
`http://localhost:$WORKER_PORT`, mkcert certs are missing; use that HTTP URL only as a process
liveness fallback, then run the local setup script or regenerate `dev/certs/localhost*.pem` before
validating browser behavior. Do not start or restart individual web services manually; recover with
`./dev/servers` or the lifecycle commands in
[`local-development index`](../../../docs/development/local-development/README.md).

The Cloudflare Worker is the only supported browser entry point. Use HTTPS for full-site validation:

```bash
https://localhost:$WORKER_PORT
```

Do not test the site through direct Next.js URLs. Direct `http://localhost:$NEXT_PORT` bypasses
edge auth, CSP, cache behavior, and `/api/*` routing. Prefer HTTPS for local Worker access because
browser APIs and production parity depend on secure-context behavior. If the launcher falls back to
`http://localhost:$WORKER_PORT`, fix local cert setup before treating browser test failures as
application failures.

Use the available browser tool or a normal browser to open that URL. Do not use `open`/`xdg-open`
from an agent shell unless the user approved GUI commands.

Poll these endpoints while services warm up:

- Backend: `http://localhost:$PORT/infra/ping`
- Lambdas: `http://localhost:$IMAGE_LAMBDA_PORT/health`
- Next.js: `http://localhost:$NEXT_PORT`
- Cloudflare Worker: `https://localhost:$WORKER_PORT` for browser validation, or the
  `http://localhost:$WORKER_PORT` fallback printed by `./dev/servers` only while diagnosing missing certs

## Stop and Descriptor Hygiene

Do not launch background service processes from an agent shell; use the herdr tabs. For normal local
service cleanup, run:

```bash
./dev/stop-services
```

It closes exactly the tabs `./dev/servers` recorded (the whole workspace if the launcher created
it) and stops the Valkey container; it never closes a workspace or tab it did not record.

When Wrangler logs `EMFILE` or browser checks fail under descriptor pressure, inspect
`cloudflare-worker/.wrangler/runtime/` logs, stop extra service copies, and confirm cleanup:

```bash
./dev/stop-services
./dev/status
```

If you still need an interactive site after cleanup, run `./dev/servers` again. A crashed server can
be restored that way without `./dev/stop-services` first. Restarting only Wrangler leaves the Worker
proxying to stopped upstreams. For Playwright specifically, keep Valkey running and retry with one
worker:

```bash
./dev/stop-services --keep-valkey
PLAYWRIGHT_MAX_WORKERS=1 pnpm run test:playwright
```

## Test Locally

Use web init for every full-stack or browser test:

```bash
source .env
pnpm run test:web-api
pnpm run test:integration:web
pnpm run test:playwright
pnpm run test:cloudflare-worker
pnpm run test:smoke:cloudflare-worker
```

Playwright and web-integration automation build production-style targets and start their own
servers. Stop dev-loop services first when a test command needs exclusive ports:

```bash
./dev/stop-services --keep-valkey
```

For local recovery symptoms and exact follow-up commands, read
[docs/development/tests.md](../../../docs/development/tests.md#local-web-validation-recovery).
