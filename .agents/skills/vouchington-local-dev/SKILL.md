---
name: vouchington-local-dev
description: Initialize, run, inspect, and recover the Voucha local stack (Docker, Next.js, Cloudflare Worker, workers, db) as herdr tabs. Use when starting the site locally, a local service is down or stale, or before local browser QA.
user-invocable: true
---

# Local Dev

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
database or Valkey is stale, re-run `./dev/initialize web`.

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

herdr talks to its socket, which the agent sandbox blocks ("Operation not permitted"): run
`./dev/servers` and every `herdr` command outside the sandbox. The launcher records its tabs in
`.local/dev-servers/herdr.json`.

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

After editing `localization/catalog/`, run `./dev/stop-services` and `./dev/servers` again so the
local catalog database is rebuilt.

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

Use web init and `source .env` for every full-stack or browser test.

Playwright and web-integration automation build production-style targets and start their own
servers. Stop dev-loop services first when a test command needs exclusive ports:

```bash
./dev/stop-services --keep-valkey
```

For local recovery symptoms and exact follow-up commands, read
[docs/development/tests.md](../../../docs/development/tests.md#local-web-validation-recovery).
