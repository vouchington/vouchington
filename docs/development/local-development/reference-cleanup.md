# Cleanup

[Back to Dev Environment Reference](README.md#cleanup)

`./dev/cleanup` (supports `--yes`) reclaims finished worktrees first, then the databases and Valkey
containers they leave behind, and prunable worktrees; `./dev/status` warns about them. Run cleanup
explicitly as maintenance when finished worktrees accumulate. Git pulls and agent session startup
do not run cleanup, so they do not wait for repository-wide scans or implicitly delete worktrees.
Scans are bounded so one run stays short; an incomplete scan prints the `./dev/cleanup` command
that continues it under the same operation lock (`./dev/cleanup --help` lists the scan options).

Reclaim runs only through `./dev/cleanup`, inside the host-wide operation lock, so it never
races another worktree's `./dev/initialize` and the sandbox exclusion covers it. Keep and deletion
rules are in the
[tooling README, "Reclaiming finished worktrees"](https://github.com/vouchington/vouchington-tooling/blob/main/packages/vouchington-tooling/README.md#reclaiming-finished-worktrees).

After moving a checkout, re-run `./dev/initialize web` first so
`.env` names the new resources. Cleanup removes only unreferenced resources in the canonical hashed
namespace and never offers legacy-named resources for automatic deletion, because another ordinary
clone may still reference them.

Cleanup fails closed before deleting anything when it cannot derive the identity of a live resource
owner. It also takes the host-wide worktree-resource operation lock and rescans ownership before
removing anything; non-main web initialization holds the same lock until `.env` publishes the new
names, so cleanup cannot delete resources another checkout is initializing. If a command reports an
active operation, let it finish and rerun. If a killed process left the lock stale, run
`./dev/unstick-locks` only after confirming nothing is still running.

Initialization records every non-main worktree in the host-wide `~/.voucha/worktree-resource-owners`
registry, and disposable full clones in `~/.voucha/disposable-checkouts`. A worktree owned by another
clone therefore protects its resources without making a future protected main checkout at the same
path disposable.

`./dev/reset` recreates the DB, flushes Valkey, and re-migrates; `./dev/teardown` removes services,
DB, and Valkey. `./dev/db-clean` alone only drops and recreates the DB (and flushes Valkey): it
leaves the DB empty and unmigrated, and refuses before flushing when the DB still has open
connections from running dev servers (`./dev/stop-services` first). Both `reset` and `teardown`, plus `./dev/reset-worktree` and `db:clean`, **refuse to run on the main
worktree** (which owns the shared `voucha` DB and `voucha-valkey` container). The
`FORCE_MAIN_RESET=1` override is human-only: agent harnesses deny it, and the scripts ignore it when
`CLAUDECODE=1` is set. A human sets it for one command and never exports it. Full clones under `.grok/worktrees`
or the temp directory are disposable and get worktree-owned databases.

`./dev/reset-worktree` (`--force` discards uncommitted changes) prepares a worktree for the next
agent task: it tears down services only when `.env` proves they belong to this worktree, fetches
`origin/main`, creates a fresh `reset-*` branch hard-reset to it, removes worktree-local generated
output while preserving dependencies, ports, certificates, and Playwright auth, then runs
`./dev/initialize monorepo`. Native-client cleanup belongs to
[vouchington-clients](https://github.com/vouchington/vouchington-clients).
