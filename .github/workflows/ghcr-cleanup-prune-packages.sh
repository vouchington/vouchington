#!/usr/bin/env bash
set -euo pipefail

helpers="$RUNNER_TEMP/vouchington-tooling/node_modules/vouchington-tooling/scripts/gha"
# shellcheck source=/dev/null
source "$helpers/ghcr-gh-api.sh"
: "${ghcr_api_error:=}"
# shellcheck source=/dev/null
source "$helpers/ghcr-referenced-digests.sh"

if [[ $(git rev-parse --is-shallow-repository) != false ]]; then
  echo '::error::GHCR cleanup needs full main history' >&2
  exit 1
fi
budget=${GHCR_DELETE_LIMIT:-200}
[[ $budget =~ ^[1-9][0-9]{0,2}$ && $budget -le 200 ]]
[[ $GHCR_KEEP_MAIN =~ ^[1-9][0-9]*$ && $GHCR_UNMERGED_MIN_AGE_DAYS =~ ^[1-9][0-9]*$ ]]
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
git rev-list HEAD > "$work/main"
cutoff=$(($(date +%s) - GHCR_UNMERGED_MIN_AGE_DAYS * 86400))
root="orgs/$GHCR_OWNER/packages/container"
read -ra packages <<< "$GHCR_PACKAGES"

plan_package() {
  local pkg=$1 dir="$work/$1"
  mkdir "$dir"
  if ! ghcr_api "$dir/pages" --paginate "$root/$pkg/versions?per_page=100"; then
    if [[ $ghcr_api_error == *'(HTTP 404)'* ]]; then
      echo "$pkg: never published, skipping"
      echo '[]' > "$dir/queue.json"
      return
    fi
    echo "::error::Cannot list $pkg: $ghcr_api_error" >&2
    exit 1
  fi

  jq -s --rawfile history "$work/main" --argjson keep "$GHCR_KEEP_MAIN" \
    --argjson cutoff "$cutoff" '
    def tags: .metadata.container.tags;
    def attachment: tags | all(startswith("sha256-"));
    def canonical: tags | length == 1 and (.[0] | test("^sha-[0-9a-f]{40}$"));
    def idle: [.created_at, .updated_at] | all(fromdateiso8601 < $cutoff);
    ($history | split("\n") | INDEX(.)) as $main
    | def merged: $main[tags[0][4:]] != null;
      (add // []) as $versions
    | ($versions | map(select(attachment | not))) as $images
    | ($images | map(select(canonical and merged)) | sort_by(.created_at, .id)
       | reverse | .[$keep:]) as $old
    | ($old + ($images | map(select(canonical and (merged | not) and idle)))) as $expired
    | INDEX($expired[]; .id) as $remove
    | ($images | map(select($remove[.id | tostring] == null))) as $survivors
    | ($survivors | map(.created_at | fromdateiso8601) | min) as $first
    | ($versions | map(select(attachment and idle and $first != null
        and (.created_at | fromdateiso8601) < $first - 86400))) as $orphans
    # Finish deleting expired images before touching their possible attachments.
    | {roots: $survivors | map(.name),
       queue: (($expired | sort_by(.created_at, .id)) + ($orphans | sort_by(.created_at, .id)))}
  ' "$dir/pages" > "$dir/plan"

  jq -r '.roots[]' "$dir/plan" > "$dir/roots"
  : > "$dir/referenced"
  if jq -e '.queue | length > 0' "$dir/plan" > /dev/null; then
    resolve_referenced "$GHCR_OWNER/$pkg" "$GHCR_OWNER" "$dir" "$dir/roots" > "$dir/referenced"
  fi
  jq --arg pkg "$pkg" --rawfile refs "$dir/referenced" '
    ($refs | split("\n") | INDEX(.)) as $protected
    | .queue | map(select($protected[.name] == null) | "\($pkg) \(.id)")
  ' "$dir/plan" > "$dir/queue.json"
}

# Registry reads dominated setup in #8341. Each reader has isolated retry and manifest state.
pids=()
for pkg in "${packages[@]}"; do
  plan_package "$pkg" &
  pids+=("$!")
done
failed=0
for pid in "${pids[@]}"; do
  wait "$pid" || failed=1
done
if ((failed)); then exit 1; fi

# Transpose the queues into rounds. Empty packages give their slots to busy ones.
jq -sr 'transpose[] | .[] | select(. != null)' "$work"/*/queue.json > "$work/order"
declare -A remaining
for pkg in "${packages[@]}"; do
  remaining[$pkg]=$(jq length "$work/$pkg/queue.json")
done
count=0
while read -r pkg id; do
  if ((count >= budget || SECONDS >= 450)); then
    echo '::notice::Cleanup budget exhausted. Remaining versions carry over to the next run.'
    break
  fi
  if [[ ${APPLY:-false} == true ]]; then
    if ! ghcr_delete "$root/$pkg/versions/$id"; then
      echo "::error::Cannot delete $pkg/$id: $ghcr_api_error" >&2
      exit 1
    fi
    echo "deleted $pkg/$id"
    sleep 1
  else
    echo "would delete $pkg/$id"
  fi
  ((count += 1))
  remaining[$pkg]=$(("${remaining[$pkg]}" - 1))
done < "$work/order"
for pkg in "${packages[@]}"; do
  echo "$pkg: ${remaining[$pkg]} eligible version(s) remaining after this plan"
done
