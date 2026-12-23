#!/usr/bin/env bash
# Sourced by the smoke scripts. The step's `timeout` ends them with SIGTERM, and their EXIT cleanup
# then removes the containers, so print each container's logs first.
TERMINATED=false
trap 'TERMINATED=true; exit 143' TERM

print_logs_if_terminated() {
  [ "$TERMINATED" = true ] || return 0
  local name
  for name in "$@"; do
    echo "✗ terminated before finishing. Logs of $name:"
    docker logs "$name" 2>&1 || true
  done
}
