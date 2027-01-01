import { defineBoundedWorkNamespace } from './registry-bounded-work-entry.mts'
import {
  MIN_DISPATCH_MAX_AGE_SECONDS,
  moderationReportsWorkConfig,
  moderationReportsWorkMaxValues,
} from '@services/moderation-reports/work-limits'
import {
  communitiesWorkConfig,
  communitiesWorkMaxValues,
  MIN_BAN_EMBEDDING_HISTORY_ROW_BUDGET,
} from '@services/communities/work-limits'
import { adminImportsWorkConfig, adminImportsWorkMaxValues } from '@queues/admin-imports/config'
import {
  followerDistributionsWorkConfig,
  followerDistributionsWorkMaxValues,
} from '@services/follower-distributions/work-limits'
import {
  spamDetectionWorkConfig,
  spamDetectionWorkMaxValues,
} from '@services/spam-detection/work-limits'
import {
  oauthFacebookWorkConfig,
  oauthFacebookWorkMaxValues,
} from '@services/oauth-facebook/work-limits'

export const backgroundWorkEntries3 = [
  defineBoundedWorkNamespace({
    namespace: 'moderation-reports-work-config',
    config: moderationReportsWorkConfig,
    label: 'Moderation Reports',
    maxValues: moderationReportsWorkMaxValues,
    minValues: { dispatch_max_age_seconds: MIN_DISPATCH_MAX_AGE_SECONDS },
    descriptions: {
      cluster_report_count_cap: 'Maximum reports counted per moderation report cluster.',
      backfill_batch_size: 'Reported targets inspected per judgement backfill batch.',
      backfill_max_batches_per_run: 'Maximum batches inspected per judgement backfill run.',
      dispatch_batch_size: 'Dispatch batch size for moderation reports processing.',
      dispatch_min_age_seconds: 'Minimum age of judgements eligible for auto-dispatch.',
      dispatch_max_age_seconds: 'Maximum age of judgements eligible for auto-dispatch.',
      judgement_report_sample_cap:
        'Reports sampled into one judgement agent prompt; bounds prompt size and cost.',
    },
  }),
  defineBoundedWorkNamespace({
    namespace: 'communities-work-config',
    config: communitiesWorkConfig,
    label: 'Communities',
    maxValues: communitiesWorkMaxValues,
    minValues: { ban_embedding_history_row_budget: MIN_BAN_EMBEDDING_HISTORY_ROW_BUDGET },
    descriptions: {
      embedded_first_posts_chunk_size:
        'Embedded first posts chunk size for communities processing.',
      recovery_page_size: 'Recovery page size for communities processing.',
      summary_email_batch_size: 'Summary email batch size for communities processing.',
      member_metric_invalidation_page_size:
        'Active memberships processed by one community metric invalidation job.',
      lift_all_active_ban_limit: 'Maximum active bans one explicit lift-all request may lift.',
      ban_embedding_history_row_budget:
        'Rows inspected per ban history job, including final match rechecks.',
    },
  }),
  defineBoundedWorkNamespace({
    namespace: 'admin-imports-work-config',
    config: adminImportsWorkConfig,
    label: 'Admin Imports',
    maxValues: adminImportsWorkMaxValues,
    descriptions: {
      max_rows_per_batch: 'Maximum rows accepted by one admin import batch.',
      max_parent_slugs_per_row: 'Maximum parent topic slugs accepted by one admin import row.',
      insert_chunk_size: 'Insert chunk size for admin imports processing.',
      dispatch_page_size: 'Pending rows one admin import dispatcher page puts on the queue.',
      recovery_batch_size: 'Stalled admin import batches one recovery sweep re-dispatches.',
    },
  }),
  defineBoundedWorkNamespace({
    namespace: 'follower-distributions-work-config',
    config: followerDistributionsWorkConfig,
    label: 'Follower Distributions',
    maxValues: followerDistributionsWorkMaxValues,
    descriptions: {
      backfill_batch_size: 'Backfill batch size for follower distributions processing.',
      recipient_chunk_size: 'Recipient chunk size for follower distributions processing.',
      shares_rss_entries: 'Maximum public shares in a profile RSS feed.',
      shares_page_scan_limit:
        'Maximum sender shares inspected per profile shares page before returning a continuation cursor.',
    },
  }),
  defineBoundedWorkNamespace({
    namespace: 'oauth-facebook-work-config',
    config: oauthFacebookWorkConfig,
    label: 'Facebook friend updates',
    maxValues: oauthFacebookWorkMaxValues,
    descriptions: {
      friend_mutation_batch_size: 'Friend mutation batch size for oauth facebook processing.',
      max_provider_pages_per_run:
        'Provider friend pages one Facebook sync job reads before it continues in a follow-up job.',
      max_finalize_batches_per_run:
        'Stale friend delete batches one Facebook sync job runs before it continues in a follow-up job.',
    },
  }),
  defineBoundedWorkNamespace({
    namespace: 'spam-detection-work-config',
    config: spamDetectionWorkConfig,
    label: 'Spam Detection',
    maxValues: spamDetectionWorkMaxValues,
    descriptions: {
      content_hash_lookback_days:
        'Days of recent posts searched for another user posting identical content.',
      embeddings_similarity_lookback_days:
        'Days of recent posts searched for another user posting a near-identical embedding.',
      embeddings_similarity_max_scan_tuples:
        'Approximate HNSW tuple budget per duplicate search when author and date filters discard candidates.',
    },
  }),
]
