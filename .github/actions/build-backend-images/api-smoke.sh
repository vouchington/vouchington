#!/usr/bin/env bash
# Smoke tests the API image: serving, health check, one-off entrypoints, and a deployed-mode boot.
set -euo pipefail
IMAGE="$IMAGE_REPOSITORY/api:$IMAGE_TAG"
# The job runs alone on a fresh hosted runner, so fixed ports are free. They are outside Linux's
# ephemeral range (32768-60999), so no outgoing connection or port-0 bind can take them.
PORT=13100
DEPLOYED_PORT=13101
POSTGRES_PORT=15432
SERVER_CONTAINER="voucha-api-server-$$"
POSTGRES_CONTAINER="voucha-api-postgres-$$"
ONE_OFF_CONTAINER="voucha-api-oneoff-$$"
ONE_OFF_OUTPUT=$(mktemp)

source "$GITHUB_ACTION_PATH/smoke-termination-logs.sh"

cleanup() {
  print_logs_if_terminated "$SERVER_CONTAINER" "$POSTGRES_CONTAINER" "$ONE_OFF_CONTAINER"
  # NODE_ENV=test registers no signal handlers, so `docker stop` only waits out its grace period.
  docker rm -f "$SERVER_CONTAINER" 2>/dev/null || true
  docker rm -f "$POSTGRES_CONTAINER" 2>/dev/null || true
  docker rm -f "$ONE_OFF_CONTAINER" 2>/dev/null || true
  rm -f "$ONE_OFF_OUTPUT"
}
trap cleanup EXIT

# The infrastructure one-off tasks run these entrypoints from the compiled image, so run
# both against a disposable database that exists only for this step.
echo "Starting disposable PostgreSQL for the schema reset and migrate entrypoints..."
run_interruptibly docker run -d --name "$POSTGRES_CONTAINER" -p "127.0.0.1:$POSTGRES_PORT:5432" \
  -e POSTGRES_USER=postgres -e POSTGRES_DB=postgres -e POSTGRES_HOST_AUTH_METHOD=trust \
  ghcr.io/vouchington/dependency-pgvector:pg18@sha256:38681dc6eaf55308e2a4c6de392d131652dcfac70e1263e35cd9b5ea3fe39782 >/dev/null
for i in $(seq 1 60); do
  if docker exec "$POSTGRES_CONTAINER" pg_isready -h 127.0.0.1 -U postgres >/dev/null 2>&1; then
    break
  fi
  if [ "$i" -eq 60 ]; then
    echo "✗ Disposable PostgreSQL did not become ready within 30s. Logs:"
    docker logs "$POSTGRES_CONTAINER"
    exit 1
  fi
  sleep 0.5
done
SMOKE_DATABASE_URL="postgres://postgres@127.0.0.1:$POSTGRES_PORT/postgres"
# The second reset runs over the fully migrated schema at PostgreSQL's default lock
# settings, which is where an unbatched DROP SCHEMA CASCADE runs out of shared memory.
for ENTRYPOINT in schema-reset.mts schema-reset.mts migrate.mts; do
  run_interruptibly docker run --rm --name "$ONE_OFF_CONTAINER" --network host \
    -e NODE_ENV=staging -e ENVIRONMENT=staging -e ALLOW_STAGING_SCHEMA_RESET=true \
    -e DATABASE_URL="$SMOKE_DATABASE_URL" -e VALKEY_URL \
    "$IMAGE" "$ENTRYPOINT"
  echo "✓ $ENTRYPOINT exited 0"
done
MIGRATED=$(docker exec "$POSTGRES_CONTAINER" psql -U postgres -d postgres -Atc "SELECT to_regclass('public.users') IS NOT NULL")
if [ "$MIGRATED" != "t" ]; then
  echo "✗ public.users is missing after schema-reset.mts and migrate.mts"
  exit 1
fi
echo "✓ schema-reset.mts (twice) and migrate.mts ran on the compiled image and public.users exists"
# A reset exits 0 even when the example eval sets fail to load, so check the rows.
SEEDED=$(docker exec "$POSTGRES_CONTAINER" psql -U postgres -d postgres -Atc "SELECT EXISTS (SELECT 1 FROM eval_sets) AND EXISTS (SELECT 1 FROM eval_cases)")
if [ "$SEEDED" != "t" ]; then
  echo "✗ eval_sets or eval_cases is empty after schema-reset.mts"
  exit 1
fi
echo "✓ schema-reset.mts loaded the example eval sets on the compiled image"

# The API reads the saved settings from PostgreSQL before it serves when Valkey has none.
echo "Starting API container on port $PORT..."
run_interruptibly docker run -d --name "$SERVER_CONTAINER" --network host \
  --env-file "$GITHUB_ACTION_PATH/s3-test-buckets.env" \
  -e NODE_ENV=test -e PORT="$PORT" -e DATABASE_URL="$SMOKE_DATABASE_URL" -e VALKEY_URL \
  -e AWS_ACCESS_KEY_ID -e AWS_SECRET_ACCESS_KEY -e AWS_SESSION_TOKEN -e AWS_REGION \
  "$IMAGE"

echo "Waiting for API to be ready (max 30s)..."
for i in $(seq 1 60); do
  if curl -sf "http://localhost:$PORT/infra/ping" >/dev/null 2>&1; then
    echo "✓ API is ready"
    break
  fi
  if [ "$i" -eq 60 ]; then
    echo "✗ API did not become ready within 30s. Logs:"
    docker logs "$SERVER_CONTAINER"
    exit 1
  fi
  sleep 0.5
done

TMPFILE=$(mktemp)
HTTP_CODE=$(curl -s -o "$TMPFILE" -w "%{http_code}" "http://localhost:$PORT/infra/ping")
BODY=$(cat "$TMPFILE")
rm -f "$TMPFILE"

if [ "$HTTP_CODE" != "200" ]; then
  echo "✗ /infra/ping returned HTTP $HTTP_CODE"
  docker logs "$SERVER_CONTAINER"
  exit 1
fi
if [ "$BODY" != "pong" ]; then
  echo "✗ /infra/ping returned '$BODY', expected 'pong'"
  exit 1
fi
echo "✓ /infra/ping returned 200 pong"
# Run the supported executable command that infrastructure uses for its local HTTP probe.
docker exec "$SERVER_CONTAINER" /app/backend/api healthcheck.mts
echo "✓ ECS health check command passed"
if docker exec -e PORT=1 "$SERVER_CONTAINER" /app/backend/api healthcheck.mts; then
  echo "✗ Health command succeeded without an HTTP listener"
  exit 1
fi
echo "✓ ECS health check command failed without a listener"
# The executable runs embedded native addons from temporary copies in TMPDIR, so that
# directory must be writable by the nonroot user the image runs as.
docker exec "$SERVER_CONTAINER" /app/backend/api image-smoke.mts

echo "Running deployed Valkey diagnostic in a fresh container..."
# Not a command substitution: the trap could not interrupt the script while it waits for one.
run_interruptibly docker run --rm --name "$ONE_OFF_CONTAINER" --network host \
  -e NODE_ENV=test -e ENVIRONMENT=test -e VALKEY_URL \
  "$IMAGE" valkey-admin.mts diagnose >"$ONE_OFF_OUTPUT"
DIAGNOSTIC_OUTPUT=$(cat "$ONE_OFF_OUTPUT")
printf '%s\n' "$DIAGNOSTIC_OUTPUT" | jq -s -e '
  length == 1 and
  (.[0] |
  keys == ["environment", "memory", "observedFlushTargetKeyCounts", "operation", "schemaVersion", "timestamp"] and
  .schemaVersion == 1 and .operation == "diagnose" and .environment == "test" and
  (.timestamp | type == "string" and test("^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9:.]+Z$")) and
  (.memory | keys == ["lazyfreePendingObjects", "maxmemoryBytes", "maxmemoryPolicy", "memFragmentationRatio", "usedMemoryBytes", "usedMemoryDatasetBytes", "usedMemoryPeakBytes", "usedMemoryRssBytes"]) and
  (.memory.usedMemoryBytes | type == "number") and
  (.memory.usedMemoryRssBytes | type == "number") and
  (.memory.usedMemoryPeakBytes | type == "number") and
  (.memory.maxmemoryBytes | type == "number") and
  (.memory.maxmemoryPolicy | type == "string" and length > 0) and
  ([.memory.usedMemoryDatasetBytes, .memory.lazyfreePendingObjects, .memory.memFragmentationRatio] | all(. == null or type == "number")) and
  (.observedFlushTargetKeyCounts | keys == ["blooms", "caches", "dynamic-config", "queues", "rate-limiter", "recently-viewed", "sessions", "unclassified"]) and
  ([.observedFlushTargetKeyCounts[]] | all(type == "number" and . >= 0 and floor == .)))
' >/dev/null
echo "✓ Deployed Valkey diagnostic returned schema-version 1 JSON"

# A command that names no entrypoint (the Node shape of an --eval override) must fail
# instead of serving. The timeout turns a regression that serves into a failed check. A serving
# container ignores SIGTERM, so -k kills the client. --foreground keeps it in this process group,
# so the step's SIGTERM reaches it too.
STATUS=0
run_interruptibly timeout --foreground -k 5s 30 docker run --rm --name "$ONE_OFF_CONTAINER" \
  --network host -e NODE_ENV=test -e ENVIRONMENT=test -e VALKEY_URL \
  "$IMAGE" --experimental-strip-types --input-type=module --eval 'x' >"$ONE_OFF_OUTPUT" 2>&1 || STATUS=$?
UNKNOWN_OUTPUT=$(cat "$ONE_OFF_OUTPUT")
if [ "$STATUS" = 0 ] || [ "$STATUS" = 124 ] || [ "$STATUS" = 137 ] || ! grep -qF 'Unknown executable command' <<<"$UNKNOWN_OUTPUT"; then
  echo "✗ the API image did not reject an unknown command (exit $STATUS). Output:"
  echo "$UNKNOWN_OUTPUT"
  exit 1
fi
echo "✓ an unknown command exited $STATUS without serving"

# The serving runs above use NODE_ENV=test, which skips the signal handlers and the deployed-only
# boot guards (schema reset and migrate use staging, but do not serve). Boot the way a deployed
# task does and require a clean exit on docker stop.
"$GITHUB_ACTION_PATH/deployed-boot-smoke.sh" "$IMAGE" "API Server: serving" \
  -e PORT="$DEPLOYED_PORT" -e DATABASE_URL="$SMOKE_DATABASE_URL"
echo "✓ API smoke test passed"
