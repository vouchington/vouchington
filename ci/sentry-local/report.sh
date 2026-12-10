#!/usr/bin/env bash
set -euo pipefail

if [ -z "$SENTRY_LOCAL_STATE" ]; then
  echo '::warning::Sentry Local did not start. Error count unavailable.'
  printf '### Sentry Local\n\nReceiver setup failed. Error count unavailable.\n' >> "$GITHUB_STEP_SUMMARY"
  exit 0
fi

read -r receiver_pid < "$SENTRY_LOCAL_STATE/pid"
trap 'kill "$receiver_pid" 2>/dev/null || true' EXIT
events="$SENTRY_LOCAL_STATE/events.ndjson"

send_probe() {
  SENTRY_DSN="http://vouchaci@127.0.0.1:$SENTRY_LOCAL_PORT/1" \
    timeout 10s node --input-type=module <<'JS'
import sentry, { sentryEnabled } from './backend/modules/on-error/sentry.mts'
if (!sentryEnabled) throw new Error('The backend SDK did not enable CI capture')
const id = sentry.captureException(new Error('Sentry Local CI capture probe'))
if (!await sentry.flush(3000)) throw new Error('The backend SDK did not flush the CI capture probe')
console.log(id)
JS
}

wait_for_probe() {
  for _ in {1..10}; do
    if grep -Fq "\"event_id\":\"$probe_id\"" "$events"; then return 0; fi
    sleep 0.2
  done
  return 1
}

if ! probe_id=$(send_probe) || ! wait_for_probe; then
  echo '::warning::Sentry Local did not record its final probe. Error count unavailable.'
  printf '### Sentry Local\n\nThe final ingest probe was missing. Error count unavailable.\n' >> "$GITHUB_STEP_SUMMARY"
  exit 0
fi

# Group by source and exception type. Never publish event messages, request context or full paths.
# Strip dynamic characters before sending event-derived values to GitHub's log and Markdown.
jq --slurp --raw-output --arg probe "$probe_id" '
  def safe: tostring | gsub("[^A-Za-z0-9_.$/-]"; "_") | .[:100];
  [.[] | select(.type == "error" and .event_id != $probe)] as $errors
  | ($errors | group_by([.source, .error_type, (.filename // "" | split("/") | last), .function])
    | map({count: length, event: first}) | sort_by(-.count)) as $groups
  | "### Sentry Local\n\nCaptured error events: \($errors | length)\n",
    ($groups[:20][] | "- \(.count) × `\(.event.source // "unknown" | safe)` `\(.event.error_type // "message" | safe)` "
      + "`\(.event.filename // "" | split("/") | last | safe)` `\(.event.function // "" | safe)`"),
    (if ($groups | length) > 20 then "\nShowing the 20 most frequent groups." else empty end)
' "$events" > "$SENTRY_LOCAL_STATE/summary.md"
tee -a "$GITHUB_STEP_SUMMARY" < "$SENTRY_LOCAL_STATE/summary.md"
