#!/usr/bin/env bash
# Helpers for loading and validating worktree-owned local resources.

if ! declare -F db_name_from_url >/dev/null 2>&1; then
  # shellcheck source=dev/lib/db-name-from-url.sh
  source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)/db-name-from-url.sh"
fi

worktree_resource_dir_from_path() {
  local path=$1
  local physical_path
  local worktree_dir

  physical_path=$(cd "$path" && pwd -P) || return 1

  # Non-repository fixture roots retain a readable basename; every real non-main checkout hashes.
  if [ ! -e "$physical_path/.git" ] || worktree_resource_is_main "$physical_path"; then
    worktree_dir=$(basename "$physical_path")
  else
    if ! declare -F git_worktree_canonical_path_hash >/dev/null 2>&1; then
      # shellcheck source=/dev/null
      source "$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd -P)/node_modules/vouchington-tooling/scripts/worktree/git-worktrees.sh"
    fi
    worktree_dir=$(git_worktree_canonical_path_hash "$physical_path") || return 1
  fi

  printf '%s' "$worktree_dir"
}

worktree_resource_identity_record() {
  local path=$1
  local kind=non-main
  local worktree_dir

  if worktree_resource_is_main "$path"; then
    kind=main
  fi

  worktree_dir=$(worktree_resource_dir_from_path "$path") || return 1
  printf '%s\n%s' "$kind" "$worktree_dir"
}

sanitize_worktree_dir() {
  local sanitized
  sanitized=$(printf '%s' "$1" | tr '/' '-' | tr -cd 'a-zA-Z0-9_-')
  printf '%s' "${sanitized:-worktree}"
}

worktree_resource_owned_db_name() {
  local current_dir
  local sanitized
  worktree_resource_is_main "$1" && { printf '%s' voucha; return; }
  current_dir=$(worktree_resource_current_dir "$1") || return 1
  sanitized=$(sanitize_worktree_dir "$current_dir")
  printf '%s' "voucha-${sanitized:0:53}"
}

worktree_resource_owned_valkey_container() {
  local current_dir
  local sanitized
  worktree_resource_is_main "$1" && { printf '%s' voucha-valkey; return; }
  current_dir=$(worktree_resource_current_dir "$1") || return 1
  sanitized=$(sanitize_worktree_dir "$current_dir")
  printf '%s' "voucha-valkey-${sanitized:0:45}"
}

worktree_resource_current_dir() {
  worktree_resource_dir_from_path "$1"
}

WORKTREE_RESOURCE_OPERATION_LOCK_ROOT="${HOME}/.voucha/worktree-resource-operations"
worktree_resource_load_operation_lock() {
  declare -F worktree_operation_lock_acquire >/dev/null 2>&1 && return 0
  # shellcheck source=/dev/null
  source "$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd -P)/node_modules/vouchington-tooling/scripts/worktree/operation-lock.sh"
}
worktree_resource_acquire_operation_lock() {
  worktree_resource_load_operation_lock || return 1
  worktree_operation_lock_acquire "$WORKTREE_RESOURCE_OPERATION_LOCK_ROOT" && return 0
  worktree_resource_report_lock_holder
  return 1
}
# Names who holds the host-wide resource lock and states that initialization stopped before
# writing a .initialized marker, so the next step is clear after a foreign lock.
worktree_resource_report_lock_holder() {
  local lock_path="$WORKTREE_RESOURCE_OPERATION_LOCK_ROOT/lock" token holder_pid=unknown
  token=$(readlink "$lock_path" 2>/dev/null || true)
  if [ ! -L "$lock_path" ] && [ ! -e "$lock_path" ]; then
    echo "The worktree resource lock $lock_path has disappeared. No .initialized marker was written. Retry ./dev/initialize." >&2
    return
  fi
  if ! [[ "$token" =~ ^owner\.[0-9]+\.[0-9]+$ ]]; then
    echo "Invalid worktree resource lock at $lock_path. No .initialized marker was written. Investigate the lock type and target before retrying ./dev/initialize. Do not remove it while an operation may be running." >&2
    return
  fi
  local owner="$WORKTREE_RESOURCE_OPERATION_LOCK_ROOT/$token"
  if [ ! -e "$owner" ] && [ ! -L "$owner" ]; then
    echo "The owner file for $lock_path is missing. No .initialized marker was written. Wait for all worktree operations to finish. If the lock remains and no operation is running, run ./dev/unstick-locks before retrying ./dev/initialize." >&2
    return
  fi
  if [ -f "$owner" ] && [ ! -L "$owner" ]; then
    holder_pid=$(cat "$owner" 2>/dev/null || true)
  fi
  if ! [[ "$holder_pid" =~ ^[1-9][0-9]*$ ]]; then
    echo "Could not identify the holder of $lock_path. No .initialized marker was written. Wait for other worktree operations to finish before retrying ./dev/initialize." >&2
    return
  fi
  echo "Error: worktree resource lock $lock_path is held by PID $holder_pid; no .initialized marker was written." >&2
  echo "Check the holder with ps -p $holder_pid. Wait for it to finish. If the process is gone and the lock remains, run ./dev/unstick-locks before retrying ./dev/initialize." >&2
}
worktree_resource_release_operation_lock() {
  worktree_resource_load_operation_lock && worktree_operation_lock_release
}
worktree_resource_clear_stale_operation_lock() {
  worktree_resource_load_operation_lock && worktree_operation_lock_clear_stale "$WORKTREE_RESOURCE_OPERATION_LOCK_ROOT"
  local rc=$?
  export WORKTREE_RESOURCE_LOCK_CLEANUP_STATUS=${WORKTREE_OPERATION_LOCK_CLEANUP_STATUS:-missing}
  return $rc
}

# is_disposable_checkout_path lives in refuse-on-main.sh.
if ! declare -F is_disposable_checkout_path >/dev/null 2>&1; then
  # shellcheck source=dev/lib/refuse-on-main.sh
  source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)/refuse-on-main.sh"
fi

worktree_resource_is_main() {
  local repo_root=$1
  [ -d "$repo_root/.git" ] || return 1
  if is_disposable_checkout_path "$repo_root"; then
    return 1
  fi
  return 0
}

# WORKTREE_DIR is a resource id (the hashed `d<12 hex>` ./dev/initialize writes to .env), never a
# filesystem path. Prints what was expected and how to fix it when given anything path-shaped.
worktree_resource_validate_dir_shape() {
  local value=${1:-}
  case "$value" in
    */*)
      echo "Error: WORKTREE_DIR must be a worktree resource id such as d0123456789ab, not a path: '$value'." >&2
      echo "Fix: unset WORKTREE_DIR and run 'source .env' (or rerun ./dev/initialize <mode>) so it holds the id written to .env." >&2
      return 1
      ;;
  esac
}

# Prints the first applied-migration checksum that no longer matches its file, using the ledger
# snapshot ./dev/initialize stored beside .initialized. No snapshot means nothing was recorded.
worktree_resource_initialized_migration_drift() {
  local repo_root=$1 snapshot=${INITIALIZED_MIGRATIONS_FILE:-$1/.initialized-migrations}
  [ -f "$snapshot" ] || return 0
  node "$repo_root/dev/lib/migration-ledger-drift.mts" "$repo_root/backend/data-stores/psql/migrations" <"$snapshot"
}

worktree_resource_registry_append() {
  local registry_dir=$1 registry=$2 line=$3
  if ! mkdir -p "$registry_dir" 2>/dev/null || ! printf '%s\n' "$line" >>"$registry" 2>/dev/null; then
    echo "Error: cannot write the worktree resource registry at $registry (permission denied or read-only)." >&2
    echo "Fix: make $registry_dir writable by this user, or run from a shell whose HOME is writable." >&2
    return 1
  fi
}

register_worktree_resource_path() {
  local path=$1
  local physical_path
  local registry_dir="${HOME}/.voucha"
  local registry="$registry_dir/worktree-resource-owners"

  [ -n "$path" ] || return 0
  physical_path=$(cd "$path" && pwd -P) || return 1
  worktree_resource_is_main "$physical_path" && return 0
  if [ -f "$registry" ] && grep -Fxq "$physical_path" "$registry"; then
    return 0
  fi
  worktree_resource_registry_append "$registry_dir" "$registry" "$physical_path"
}

register_disposable_checkout_path() {
  local path=$1
  local physical_path
  local registry_dir="${HOME}/.voucha"
  local registry="$registry_dir/disposable-checkouts"

  [ -n "$path" ] || return 0
  physical_path=$(cd "$path" && pwd -P) || return 1
  if [ -f "$registry" ] && grep -Fxq "$physical_path" "$registry"; then
    return 0
  fi
  worktree_resource_registry_append "$registry_dir" "$registry" "$physical_path"
}

refuse_shared_resources_on_disposable() {
  local script_name=$1
  local repo_root=$2
  local db_name=$3
  local valkey_container=${4:-}
  local current_dir

  if worktree_resource_is_main "$repo_root"; then
    return 0
  fi
  current_dir=$(worktree_resource_current_dir "$repo_root")
  worktree_resource_validate_dir_shape "${WORKTREE_DIR:-}" || exit 1
  if [ -z "${WORKTREE_DIR:-}" ] || [ "$WORKTREE_DIR" != "$current_dir" ]; then
    echo "Error: $script_name refuses to operate on another checkout's resources from a disposable clone." >&2
    exit 1
  fi
  if [ "$db_name" = "voucha" ] || [ "$valkey_container" = "voucha-valkey" ]; then
    echo "Error: $script_name refuses to operate on shared main resources from a disposable checkout." >&2
    echo "This checkout is disposable but DATABASE_URL or VALKEY_CONTAINER still names the shared voucha resources." >&2
    echo "Run ./dev/initialize web to assign worktree-owned resources." >&2
    exit 1
  fi
}

worktree_resource_clear_env() {
  unset PORT NEXT_PORT WEB_PORT WORKER_PORT IMAGE_LAMBDA_PORT INSPECTOR_PORT STORYBOOK_PORT
  unset VALKEY_URL VALKEY_SESSION_URL VALKEY_CACHE_URL VALKEY_RATE_LIMITER_URL
  unset VALKEY_DYNAMIC_CONFIG_URL VALKEY_WORKER_QUEUE_URL VALKEY_CONTAINER
  unset DATABASE_URL WORKTREE_DIR
}

worktree_resource_source_env() {
  local repo_root=$1

  worktree_resource_clear_env
  [ -f "$repo_root/.env" ] || return 1

  set -a
  # shellcheck source=/dev/null
  source "$repo_root/.env" || {
    set +a
    worktree_resource_clear_env
    return 1
  }
  set +a
}

worktree_resource_load_current_env() {
  local repo_root=$1
  local current_worktree_dir

  if ! worktree_resource_source_env "$repo_root"; then
    return 1
  fi

  current_worktree_dir=$(worktree_resource_current_dir "$repo_root")
  if ! worktree_resource_is_main "$repo_root"; then
    if [ -z "${WORKTREE_DIR:-}" ] || [ "${WORKTREE_DIR:-}" != "$current_worktree_dir" ]; then
      worktree_resource_clear_env
      return 1
    fi
  fi
}

# Validates that this worktree owns real, non-stale backend-level resources:
# a sourceable .env with a WORKTREE_DIR matching this checkout, a resolvable
# DATABASE_URL and VALKEY_CONTAINER, and (off main) resource names that are
# not the shared main-worktree names. This is the base rung every stronger
# capability (web) builds on — it does not require any CF Worker or Next.js
# artifacts to exist.
worktree_resource_validate_backend_init() {
  local repo_root=$1
  local current_worktree_dir db_name

  export WORKTREE_RESOURCE_STATUS=ok

  if [ ! -f "$repo_root/.env" ]; then
    export WORKTREE_RESOURCE_STATUS=missing-env
    return 1
  fi

  if [ ! -f "$repo_root/.valkey-port" ]; then
    export WORKTREE_RESOURCE_STATUS=missing-valkey-port
    return 1
  fi

  if ! worktree_resource_source_env "$repo_root"; then
    export WORKTREE_RESOURCE_STATUS=bad-env
    return 1
  fi

  current_worktree_dir=$(worktree_resource_current_dir "$repo_root")
  if [ -z "${WORKTREE_DIR:-}" ]; then
    export WORKTREE_RESOURCE_STATUS=missing-worktree-dir
    return 1
  fi
  if [ "$WORKTREE_DIR" != "$current_worktree_dir" ]; then
    export WORKTREE_RESOURCE_STATUS=stale-env
    return 1
  fi

  if [ -z "${DATABASE_URL:-}" ]; then
    export WORKTREE_RESOURCE_STATUS=missing-database-url
    return 1
  fi
  db_name=$(DATABASE_URL="$DATABASE_URL" db_name_from_url)
  if [ -z "$db_name" ]; then
    export WORKTREE_RESOURCE_STATUS=missing-database-name
    return 1
  fi

  if [ -z "${VALKEY_CONTAINER:-}" ]; then
    export WORKTREE_RESOURCE_STATUS=missing-valkey-container
    return 1
  fi

  if ! worktree_resource_is_main "$repo_root"; then
    if [ "$db_name" = "voucha" ] || [ "$VALKEY_CONTAINER" = "voucha-valkey" ]; then
      export WORKTREE_RESOURCE_STATUS=main-resource
      return 1
    fi
  fi
}

# Readiness (not ownership): succeeds only when no applied migration was edited in place since
# the last initialization. Kept apart from the ownership validators so teardown and reset can
# still remove the resources of a worktree whose database went stale.
worktree_resource_validate_migrations_current() {
  if [ -n "$(worktree_resource_initialized_migration_drift "$1" 2>/dev/null)" ]; then
    export WORKTREE_RESOURCE_STATUS=stale-migrations
    return 1
  fi
}

# Checks that the ports embedded in cloudflare-worker/.dev.vars and
# web/.env.local still match the ports currently sourced from .env. SITEMAP_BASE_URL
# accepts either http or https so mkcert cert state never false-demotes web init.
# Must be called after worktree_resource_source_env has populated
# PORT/NEXT_PORT/WORKER_PORT/IMAGE_LAMBDA_PORT in the current shell. Callers run
# under `set -u` (dev/initialize:2) even from inside a `$( )` command substitution,
# so an otherwise backend-valid .env that is simply missing one of these four port
# lines must not abort the shell via an unbound-variable expansion — it must
# fail this check like any other mismatch. Guard every expansion with `:-`
# so a missing value produces a fixed string no real `.dev.vars`/`.env.local`
# line can match, rather than a fatal abort.
worktree_resource_web_ports_consistent() {
  local repo_root=$1

  grep -qxF "BACKEND_ORIGIN=http://localhost:${PORT:-}" "$repo_root/cloudflare-worker/.dev.vars" \
    && grep -qxF "WEB_ORIGIN=http://localhost:${NEXT_PORT:-}" "$repo_root/cloudflare-worker/.dev.vars" \
    && (
      grep -qxF "SITEMAP_BASE_URL=http://localhost:${WORKER_PORT:-}" "$repo_root/web/.env.local" \
        || grep -qxF "SITEMAP_BASE_URL=https://localhost:${WORKER_PORT:-}" "$repo_root/web/.env.local"
    ) \
    && grep -qxF "IMAGE_ORIGIN=http://localhost:${IMAGE_LAMBDA_PORT:-}" "$repo_root/web/.env.local"
}

# Validates web capability: everything worktree_resource_validate_backend_init
# checks, plus that the CF Worker and Next.js artifact files exist and their
# embedded ports have not drifted from .env. Do not clobber
# WORKTREE_RESOURCE_STATUS after a backend-level failure — callers dispatch on
# statuses like missing-valkey-port/missing-env that only the backend check
# produces.
worktree_resource_validate_web_init() {
  local repo_root=$1

  if ! worktree_resource_validate_backend_init "$repo_root"; then
    return 1
  fi

  if [ ! -f "$repo_root/cloudflare-worker/.dev.vars" ]; then
    export WORKTREE_RESOURCE_STATUS=missing-worker-env
    return 1
  fi

  if [ ! -f "$repo_root/web/.env.local" ]; then
    export WORKTREE_RESOURCE_STATUS=missing-web-env-local
    return 1
  fi

  if ! worktree_resource_web_ports_consistent "$repo_root"; then
    export WORKTREE_RESOURCE_STATUS=stale-web-ports
    return 1
  fi
}
