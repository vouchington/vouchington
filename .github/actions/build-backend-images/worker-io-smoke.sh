#!/usr/bin/env bash
# Smoke tests the worker-io image: boot, a heartbeat job, its IO-only contents, and a deployed-mode boot.
set -euo pipefail
IMAGE="$IMAGE_REPOSITORY/worker-io:$IMAGE_TAG"
WORKER_CONTAINER="voucha-worker-io-$$"
ONE_OFF_CONTAINER="voucha-worker-io-oneoff-$$"

source "$GITHUB_ACTION_PATH/smoke-termination-logs.sh"

cleanup() {
  print_logs_if_terminated "$WORKER_CONTAINER" "$ONE_OFF_CONTAINER"
  # NODE_ENV=test registers no signal handlers, so `docker stop` only waits out its grace period.
  docker rm -f "$WORKER_CONTAINER" "$ONE_OFF_CONTAINER" 2>/dev/null || true
}
trap cleanup EXIT

# Run only the universal heartbeat queue: exclude every IO-class queue the app expands
# from the worker queue policy (SQS consumers skip themselves without queue URLs).
WORKER_QUEUE_EXCLUDES=$(jq -er '(.ioCapableQueues - .sqsConsumerQueues) | if length == 0 then error("worker-io has no queues") else map("-" + .) | join(",") end' \
  backend/modules/worker-queue-inventory/worker-queue-policy.json)

echo "Starting worker-io container..."
run_interruptibly docker run -d --name "$WORKER_CONTAINER" --network host \
  --env-file "$GITHUB_ACTION_PATH/s3-test-buckets.env" \
  -e NODE_ENV=test \
  -e QUEUES="$WORKER_QUEUE_EXCLUDES" \
  -e VALKEY_URL \
  -e AWS_ACCESS_KEY_ID -e AWS_SECRET_ACCESS_KEY -e AWS_SESSION_TOKEN -e AWS_REGION \
  "$IMAGE"

WORKER_READY=false
for _ in $(seq 1 20); do
  if ! docker inspect --format='{{.State.Running}}' "$WORKER_CONTAINER" 2>/dev/null | grep -q true; then
    echo "✗ Worker-io container stopped unexpectedly. Logs:"
    docker logs "$WORKER_CONTAINER"
    exit 1
  fi
  LOGS=$(docker logs "$WORKER_CONTAINER" 2>&1)
  if echo "$LOGS" | grep -qE "(^|[[:space:]])(Error:|Cannot find module|ENOENT|EACCES)"; then
    echo "✗ Worker-io failed during initialization. Logs:"
    echo "$LOGS"
    exit 1
  fi
  if echo "$LOGS" | grep -q "Workers: workers loaded."; then
    WORKER_READY=true
    break
  fi
  sleep 0.5
done

if [ "$WORKER_READY" = false ]; then
  echo "✗ Worker-io did not finish initializing within 10s. Logs:"
  docker logs "$WORKER_CONTAINER"
  exit 1
fi

echo "Enqueueing heartbeat job from a second container of the image..."
run_interruptibly docker run --rm --name "$ONE_OFF_CONTAINER" --network host \
  --env-file "$GITHUB_ACTION_PATH/s3-test-buckets.env" \
  -e NODE_ENV=test -e VALKEY_URL \
  "$IMAGE" enqueue-heartbeat.mts

JOB_DONE=false
for _ in $(seq 1 30); do
  WORKER_LOGS=$(docker logs "$WORKER_CONTAINER" 2>&1)
  if echo "$WORKER_LOGS" | grep -A1 "Worker job completed" | grep -E "job_name\"?: ?[\"']heartbeat" >/dev/null; then
    JOB_DONE=true
    break
  fi
  sleep 0.5
done

if [ "$JOB_DONE" = false ]; then
  echo "✗ Heartbeat job did not complete within 15s. Logs:"
  docker logs "$WORKER_CONTAINER"
  exit 1
fi
echo "✓ Heartbeat job completed"

# The executable runs embedded native addons from temporary copies in TMPDIR, so that
# directory must be writable by the nonroot user the image runs as.
docker exec "$WORKER_CONTAINER" /app/backend/worker-io image-smoke.mts io
# NODE_ENV=test skips the signal handlers; prove a deployed-mode boot and a clean stop.
"$GITHUB_ACTION_PATH/deployed-boot-smoke.sh" "$IMAGE" "Workers: workers loaded." \
  -e QUEUES="$WORKER_QUEUE_EXCLUDES"

echo "✓ Worker-io smoke test passed"
