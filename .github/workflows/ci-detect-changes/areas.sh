#!/usr/bin/env bash
area() {
  if [ "$FULL" = true ] || { [ "$DOCS_ONLY" != true ] && { [ "$WORKFLOW_ACTION_CHANGES" = true ] || [ "$1" = true ]; }; }; then
    echo true
  else
    echo false
  fi
}
explain_analyze=${EXPLAIN_ANALYZE:-}
backend_needed=$BACKEND
if [ "${SEED_ARTICLE_CHANGED:-}" = true ]; then
  explain_analyze=true
fi
if [ "$explain_analyze" = true ]; then
  backend_needed=true
fi
{
  echo "explain-analyze=$explain_analyze"
  echo "backend=$(area "$backend_needed")"
  echo "web=$(area "$WEB")"
  echo "cloudflare-worker=$(area "$CLOUDFLARE_WORKER")"
  echo "lambdas=$(area "$LAMBDAS")"
  echo "tooling=$(area "$TOOLING")"
  echo "i18n-route-bounds=$(area "$I18N_ROUTE_BOUNDS")"
} >> "$GITHUB_OUTPUT"
