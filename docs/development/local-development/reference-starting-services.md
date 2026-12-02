# Starting Services

[Back to Dev Environment Reference](README.md#starting-services)

Run `./dev/initialize web`, then `./dev/servers` from a [herdr](https://herdr.dev) pane (it fails
with a clear message outside herdr). Open `https://localhost:$WORKER_PORT` (mkcert certs required).
If `./dev/servers` prints an `http://` URL, certs are missing; use it only as a process liveness
fallback. Agents run `source .env` then `./dev/servers`, poll the backend (`/infra/ping`), lambdas
(`/health`), and Next.js ports until ready, and stop with `./dev/stop-services`, which preserves DB
data. herdr commands need the herdr socket, which agent sandboxes block; run them outside the sandbox.

`./dev/servers` adds one tab per server, labelled `nextjs`, `backend`, `worker`, `cloudflare`, and
`lambdas`, to the herdr workspace of the worktree it runs in. Each tab runs
`./dev/service-window <name>`. The `worker` runs every policy-managed queue
(`WORKER_QUEUE_CLASS=all`, which is mutually exclusive with `QUEUES`, so a `QUEUES` value from `.env`
makes the worker exit at startup). Pass `--focus` to focus the first tab and `-v` to run the servers
with `DEV_SERVERS_LOG_LEVEL=info`.

- **Which workspace.** `./dev/servers` refuses in the main checkout, so dev servers never add tabs
  to the primary workspace; create a herdr worktree (`herdr worktree create --workspace <primary id>
  --branch <name> --base origin/main --label <label> --no-focus`) and run `./dev/initialize web` and
  `./dev/servers` there. The launcher reads `herdr worktree list`. A herdr worktree workspace that
  already exists gets the tabs added there; that workspace is never renamed or closed. When its only
  tab is the idle default shell tab (label `1`, one pane at the worktree root, nothing running),
  that tab becomes the first server's tab so no spare tab is left over; the workspace still counts
  as not created by the launcher. Otherwise the launcher runs
  `herdr worktree open --no-focus`, which groups a new workspace under the repository's primary
  workspace, and uses its root pane as the first server's tab so no spare tab is left over. It never
  passes `--label`, because that renames a workspace that is already open; if `worktree open` reports
  `already_open`, the workspace is treated as not created by the launcher.
- **State.** `.local/dev-servers/herdr.json` records the workspace, whether the launcher created it,
  and the tab and pane of each server. A lock directory next to it keeps two launchers from racing.
- **Rerunning.** A later `./dev/servers` keeps live tabs, recreates missing ones, and reruns the command
  in a tab whose pane has only its shell in the foreground. Running servers are not touched.
- **Stopping.** `./dev/stop-services` closes exactly the recorded tabs whose label still matches (or the
  whole workspace when the launcher created it), then deletes the state file. A tab or workspace that
  holds the calling pane is closed last. When `docker ps` fails it warns, still closes the servers,
  and exits 1, so `./dev/teardown` stops before dropping the database until Docker is reachable.

Before creating the tabs, `./dev/servers` builds or reuses the worktree-local localization database at
`.local/localization/catalog.sqlite`. After editing `localization/catalog/`, run `./dev/stop-services`
and `./dev/servers` again so the revision check rebuilds it.
