#!/usr/bin/env bash
set -euo pipefail

# Test mode skips deployed signal handlers. Exercise ECS's SIGTERM by default.

WORKER=${1:-worker-io}
STOP_SIGNAL=TERM
case "$WORKER" in
  worker-io) WORKER_OUTPUT_LOG=worker-output.log ;;
  worker-cpu) WORKER_OUTPUT_LOG=worker-cpu-output.log ;;
  worker-cpu-sigint)
    WORKER_OUTPUT_LOG=worker-cpu-sigint-output.log
    STOP_SIGNAL=INT
    ;;
  *) echo "Unknown worker: $WORKER" >&2; exit 1 ;;
esac

# How long a slow-but-healthy start may take. This is not a liveness check: a worker
# that crashes or fails initialization is caught within milliseconds by the checks
# inside the loop, so this budget only bounds startup latency on a noisy CI runner.
# A healthy start logs readiness in roughly 3s, which left the previous 10s budget
# little headroom on a shared runner. Kept equal to the server script's budget.
STARTUP_TIMEOUT_SECONDS=30
POLL_INTERVAL_SECONDS=0.5
STARTUP_POLL_ATTEMPTS=$((STARTUP_TIMEOUT_SECONDS * 2))

# The compiled probes inherit the test bucket names from the Bun compile step.
if [ "$WORKER" = worker-cpu-sigint ]; then
  # Bash ignores SIGINT for background jobs. Reset it in the child after Bash
  # forks. GNU env execs the compiled worker, keeping $! as its PID (#4252).
  NODE_ENV='test' env --default-signal=INT "${WORKER_CPU_EXECUTABLE:?}" serve.mts > "$WORKER_OUTPUT_LOG" 2>&1 &
elif [ "$WORKER" = worker-cpu ]; then
  NODE_ENV='test' "${WORKER_CPU_EXECUTABLE:?}" serve.mts > "$WORKER_OUTPUT_LOG" 2>&1 &
elif [ -n "${WORKER_IO_EXECUTABLE:-}" ]; then
  NODE_ENV='test' "$WORKER_IO_EXECUTABLE" serve.mts > "$WORKER_OUTPUT_LOG" 2>&1 &
else
  NODE_ENV='test' bun --no-env-file --preload ./test-helpers/s3-test-environment.mts entrypoints/worker-io/serve.mts > "$WORKER_OUTPUT_LOG" 2>&1 &
fi
WORKER_PID=$!
# A failed probe must not leave a worker consuming jobs or holding the port.
trap 'kill -KILL "$WORKER_PID" 2>/dev/null || true' EXIT

# Small delay to ensure log file is created and initial output is written
sleep 0.1

# Wait for worker to load
for i in $(seq 1 "$STARTUP_POLL_ATTEMPTS"); do
  # Check if worker process is still alive
  if ! kill -0 $WORKER_PID 2>/dev/null; then
    echo "✗ Error: Worker process died unexpectedly. Output:"
    cat "$WORKER_OUTPUT_LOG"
    exit 1
  fi
  
  # Check for success message first — non-fatal warnings may follow
  if grep -qF "Workers: workers loaded." "$WORKER_OUTPUT_LOG"; then
    echo "✓ Worker loaded successfully"
    break
  fi

  # Check for fatal error patterns (exclude WARN-level lines from glide-mq/Valkey)
  if grep -v ' WARN ' "$WORKER_OUTPUT_LOG" 2>/dev/null | grep -qE "(Error:|is required|Cannot find module|ENOENT|EACCES)"; then
    echo "✗ Error: Worker failed during initialization. Output:"
    cat "$WORKER_OUTPUT_LOG"
    exit 1
  fi
  
  # If we've reached the max iterations, fail
  if [ "$i" -eq "$STARTUP_POLL_ATTEMPTS" ]; then
    echo "✗ Error: Worker did not log readiness within ${STARTUP_TIMEOUT_SECONDS} seconds."
    # The process is still alive and has logged no fatal error — otherwise one of the
    # checks above would have fired — so say so explicitly. An empty log below is the
    # finding, not a missing diagnostic.
    echo "Process $WORKER_PID still running; $(wc -c < "$WORKER_OUTPUT_LOG" | tr -d ' ') bytes of output:"
    cat "$WORKER_OUTPUT_LOG"
    exit 1
  fi
  sleep "$POLL_INTERVAL_SECONDS"
done

# Brief pause to ensure worker is fully initialized
sleep 1

# Verify worker is still running before killing
if ! kill -0 $WORKER_PID 2>/dev/null; then
  echo "✗ Error: Worker process died unexpectedly. Output:"
  cat "$WORKER_OUTPUT_LOG"
  exit 1
fi

# Exercise the migration queue in the worker-io probe only.
if [ "$WORKER" = worker-io ]; then
  # Enqueue a migration job and verify it completes (migrations already ran, so it's a no-op).
  # Resolve @queues/psql from the worker-io entrypoint's dependency closure — the backend hub
  # no longer declares every workspace package.
  (cd entrypoints/worker-io && bun --no-env-file -e "import('@queues/psql/enqueues').then(m => m.enqueueRunMigrations())") &
  ENQUEUE_PID=$!

  JOB_TIMEOUT=15
  for i in $(seq 1 $JOB_TIMEOUT); do
    # CI prints the fields on the lines after the message, so read one line past it.
    if grep -A1 "Worker job completed" "$WORKER_OUTPUT_LOG" | grep -E "job_name\"?: ?[\"']runMigrations" >/dev/null; then
      echo "✓ Migration job completed successfully"
      break
    fi
    if [ "$i" -eq "$JOB_TIMEOUT" ]; then
      echo "✗ Error: Migration job did not complete within $JOB_TIMEOUT seconds. Output:"
      cat "$WORKER_OUTPUT_LOG"
      kill $ENQUEUE_PID 2>/dev/null || true
      exit 1
    fi
    sleep 1
  done
  kill $ENQUEUE_PID 2>/dev/null || true
fi

kill -s "$STOP_SIGNAL" "$WORKER_PID"

# Wait for process to exit with timeout
SHUTDOWN_TIMEOUT=15
for i in $(seq 1 $SHUTDOWN_TIMEOUT); do
  if ! kill -0 $WORKER_PID 2>/dev/null; then
    trap - EXIT
    status=0
    wait "$WORKER_PID" || status=$?
    # Require actual interruption for the SIGINT probe. A clean exit is also
    # valid for the existing SIGTERM shutdown check.
    case "$STOP_SIGNAL:$status" in
      INT:130|TERM:143|TERM:0) ;;
      *)
        echo "✗ $WORKER exited with status $status after SIG$STOP_SIGNAL"
        cat "$WORKER_OUTPUT_LOG"
        exit 1
        ;;
    esac
    echo "✓ $WORKER started and stopped on SIG$STOP_SIGNAL"
    exit 0
  fi
  sleep 1
done

echo "✗ Error: Worker did not exit within $SHUTDOWN_TIMEOUT seconds (process still running after graceful shutdown)"
cat "$WORKER_OUTPUT_LOG"

echo ""
echo "=== Leak Detection: open file descriptors for PID $WORKER_PID ==="
echo "(Unix sockets staying open after close() indicate fd/handle leaks)"
lsof -p "$WORKER_PID" 2>/dev/null || echo "(lsof unavailable)"

exit 1
