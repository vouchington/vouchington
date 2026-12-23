#!/usr/bin/env bash
# Sourced by the smoke scripts. The step's `timeout` ends them with SIGTERM, and their EXIT cleanup
# then removes the containers, so print each container's logs first.
TERMINATED=false
INTERRUPTIBLE_PID=
# `timeout` signals the script and then its process group; ignore the second so cleanup finishes.
trap 'trap "" TERM; TERMINATED=true; exit 143' TERM
# The trap can fire while a caller's redirect is in effect, so keep the step's output for the logs.
exec 3>&1

# Bash runs a trap only after its foreground command exits, and an attached `docker run` does not
# exit while its container ignores SIGTERM. A trapped signal interrupts `wait`, so run every
# `docker run` through this.
run_interruptibly() {
  local status=0
  "$@" 3>&- &
  INTERRUPTIBLE_PID=$!
  wait "$INTERRUPTIBLE_PID" || status=$?
  INTERRUPTIBLE_PID=
  return "$status"
}

print_logs_if_terminated() {
  [ "$TERMINATED" = true ] || return 0
  local name
  for name in "$@"; do
    docker inspect "$name" >/dev/null 2>&1 || continue
    echo "✗ terminated before finishing. Logs of $name:"
    docker logs "$name" 2>&1 || true
  done >&3
  # The interrupted command is still running; end it so that it does not outlive the script.
  [ -z "$INTERRUPTIBLE_PID" ] || kill -9 "$INTERRUPTIBLE_PID" 2>/dev/null || true
}
