#!/usr/bin/env bash
node ci/native-coverage.mts \
backend/scripts/explain-analyze/output/pruning-v8 \
backend/scripts/explain-analyze/output/retirement-coverage \
'backend/data-stores/psql/migration-runner/before-retire-monthly-partition.mts' \
'backend/data-stores/psql/migrate.mts' \
'backend/services/data-retention/cleanup-text-embeddings.mts' \
'backend/data-stores/psql/explain-analyze.mts' \
'backend/data-stores/psql/ai-usage-monthly-partition.mts' \
'backend/services/ai-usage/record.mts' \
'backend/services/crawls/{dispatch-per-hostname,dispatch-tier-urls}.mts' \
'backend/services/crawler-referral-links/dispatch.mts' \
'backend/services/rss-feeds/{get-to-fetch,crawl-config,update,update-fields,update-state-helpers}.mts' \
'backend/services/referral-link-unfurl/dispatch.mts' \
'backend/services/stories/story-post-related-url-projection-{work,reconcile,dispatch}.mts' \
'backend/services/stories/story-post-related-url-projection.mts' \
'backend/services/openai-moderation/{delete-flagged,quarantine-reconciliation}.mts' \
'backend/workers/openai-moderation/processors/openai-moderation-omni-single.mts' \
'backend/scripts/explain-analyze/run-scenarios/{community-round-trips,conversation-participant-admission,modmail-option-a,modmail-first-reply}.mts' \
'backend/scripts/explain-analyze/run-scenarios/{ai-usage-lookups,url-identities}.mts' \
'backend/scripts/explain-analyze/{capture-passes,capture-scan-probes,raw-pool-query-capture,run-support,select-captured-queries}.mts' \
'backend/scripts/explain-analyze/run-scenarios/{aggregate-existence,notification-population,notification-visibility,query-shape-no-ops}.mts' \
'backend/scripts/explain-analyze/pruning/{run,retirement-controls,retirement-fixture,retirement-schema,retirement-transaction,migration-*}.mts' \
'backend/scripts/explain-analyze/pruning/idle-embedding-retention.mts'
