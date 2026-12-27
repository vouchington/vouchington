#!/usr/bin/env bash
set -euo pipefail
IMAGE="$IMAGE_REPOSITORY/web:$IMAGE_TAG"
PORTS=$(python3 node_modules/vouchington-tooling/scripts/allocate-browser-safe-ports.py 2)
read -r PORT BACKEND_PORT <<< "$PORTS"
SMOKE_TMP_DIR=$(mktemp -d "${RUNNER_TEMP}/web-image-smoke.XXXXXX")
cleanup() {
  if [ -n "${CONTAINER:-}" ]; then
    docker stop "$CONTAINER" >/dev/null 2>&1 || true
    docker rm "$CONTAINER" >/dev/null 2>&1 || true
  fi
  if [ -n "${BACKEND_PID:-}" ]; then
    kill "$BACKEND_PID" 2>/dev/null || true
    wait "$BACKEND_PID" 2>/dev/null || true
  fi
  rm -rf "$SMOKE_TMP_DIR"
}
trap cleanup EXIT
node web/test-helpers/compile-localization-smoke-catalog.mts "$SMOKE_TMP_DIR/catalog.sqlite"
LOCALIZATION_SQLITE_PATH="$SMOKE_TMP_DIR/catalog.sqlite" \
  node web/test-helpers/localization-smoke-backend.mts "$BACKEND_PORT" 0.0.0.0 > "$SMOKE_TMP_DIR/backend.log" 2>&1 &
BACKEND_PID=$!
for i in $(seq 1 30); do
  if curl --max-time 2 -fsS "http://127.0.0.1:$BACKEND_PORT/health" >/dev/null 2>&1; then break; fi
  if ! kill -0 "$BACKEND_PID" 2>/dev/null; then
    cat "$SMOKE_TMP_DIR/backend.log"
    exit 1
  fi
  sleep 0.2
done
if ! curl --max-time 2 -fsS "http://127.0.0.1:$BACKEND_PORT/health" >/dev/null; then
  cat "$SMOKE_TMP_DIR/backend.log"
  exit 1
fi
CONTAINER=$(docker run -d -p "$PORT:3000" --add-host=host.docker.internal:host-gateway \
  -e API_BASE_URL="http://host.docker.internal:$BACKEND_PORT" \
  -e HOSTNAME=eni-test-fargate.ecs.internal -e ALLOW_TURNSTILE_TEST_KEY=true \
  -e AWS_ACCESS_KEY_ID -e AWS_SECRET_ACCESS_KEY -e AWS_SESSION_TOKEN -e AWS_REGION "$IMAGE")
echo "Waiting for web server to be ready (max 30s)..."
for i in $(seq 1 60); do
  if curl -sf "http://localhost:$PORT/" >/dev/null 2>&1; then
    break
  fi
  if [ "$i" -eq 60 ]; then
    echo "✗ Web server did not respond within 30s"
    docker logs "$CONTAINER"
    exit 1
  fi
  sleep 0.5
done

# A missing AOT page bundle can return an empty 200 (#8988). Read status and
# body from the same request. A healthy home page does not prove /healthz rendered.
check_response() {
  local path=$1 output=$2 marker=$3 expected_type=${4:-} metadata status content_type
  metadata=$(curl --max-time 10 -sS -o "$output" -w "%{http_code} %{content_type}" "http://localhost:$PORT$path")
  status=${metadata%% *}
  content_type=${metadata#* }
  if [ "$status" != "200" ]; then
    echo "✗ $path returned HTTP $status"
    docker logs "$CONTAINER"
    exit 1
  fi
  if [[ -n "$expected_type" && "${content_type%%;*}" != "$expected_type" ]]; then
    echo "✗ $path returned HTTP 200 without $expected_type"
    docker logs "$CONTAINER"
    exit 1
  fi
  if ! grep -Fq "$marker" "$output"; then
    echo "✗ $path returned 200 without the expected content ($(wc -c < "$output") bytes)"
    docker logs "$CONTAINER"
    exit 1
  fi
  echo "✓ $path returned the expected content"
}

check_response / "$SMOKE_TMP_DIR/home.html" '</html>'
check_response /healthz "$SMOKE_TMP_DIR/health.html" '<span>ok</span>'

# Next loads route handlers separately from pages. A missing AOT handler can
# return 500 while both pages above render successfully (#8988).
check_response /robots.txt "$SMOKE_TMP_DIR/robots.txt" 'User-Agent: *'
# The layout embeds the same event in HTML. Require the handler's JavaScript media type.
check_response /runtime-sentry-config.js "$SMOKE_TMP_DIR/config.js" 'voucha:runtime-public-config-ready' 'application/javascript'

# Mirror the ECS container health check: probe loopback *inside* the container.
# This catches HOSTNAME bind mismatches — the ECS health check runs inside the
# container and connects to 127.0.0.1:3000, not through the published host port.
docker exec "$CONTAINER" node -e "fetch('http://127.0.0.1:3000/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
echo "✓ /healthz loopback (ECS health-check path) returned 200"

# Assert that test attributes are successfully stripped in production builds
if grep -qE 'data-(pw|testid)=' "$SMOKE_TMP_DIR/home.html"; then
  echo "✗ HTML output contains unstripped test attributes (data-pw or data-testid) in production build"
  exit 1
fi
echo "✓ / returned 200 and test attributes are successfully stripped"
