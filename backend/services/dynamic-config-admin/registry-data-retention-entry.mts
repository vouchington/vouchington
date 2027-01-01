import { MCP_CALL_AUDIT_RETENTION } from '@services/data-retention/operational-history-retention-windows'
import { DATA_RETENTION_MAX_VALUES, dataRetentionConfig } from '@services/data-retention/config'
import { FOLLOWER_DELIVERY_RETENTION_MIN_DAYS } from '@services/data-retention/follower-retention-windows'
import { defineDynamicConfigNamespace } from 'valkyries/dynamic-config'
import { dataRetentionCopyrightFields } from './registry-data-retention-copyright-fields.mts'

export const dataRetentionRegistryEntry = defineDynamicConfigNamespace({
  namespace: 'data-retention-config',
  label: 'Data Retention',
  description: 'Retention windows and per-run batch bounds for general and moderation cleanup.',
  config: dataRetentionConfig,
  access: { update_roles: ['developer'] },
  fields: {
    follower_delivery_retention_days: {
      description:
        'Days to keep something sent to followers, its note and delivery records, once no notification holds it. The other follower windows are never shorter.',
      minValue: FOLLOWER_DELIVERY_RETENTION_MIN_DAYS,
      maxValue: DATA_RETENTION_MAX_VALUES.follower_delivery_retention_days,
      integer: true,
    },
    profile_share_retention_days: {
      description:
        'Days to keep published shares for the Shared profile tab and public RSS feed before cleanup.',
      minValue: FOLLOWER_DELIVERY_RETENTION_MIN_DAYS,
      maxValue: DATA_RETENTION_MAX_VALUES.profile_share_retention_days,
      integer: true,
    },
    pruned_send_note_retention_days: {
      description:
        'Days a sent note is kept after the system hides its notification, so a restored notification still has it.',
      minValue: FOLLOWER_DELIVERY_RETENTION_MIN_DAYS,
      maxValue: DATA_RETENTION_MAX_VALUES.pruned_send_note_retention_days,
      integer: true,
    },
    athena_cleanup_enabled: {
      description:
        'Permanently delete expired Iceberg rows during daily Firehose analytics cleanup.',
    },
    community_moderator_scan_page_size: {
      description:
        'Moderator memberships read before checking account eligibility in one purge page.',
      minValue: 1,
      maxValue: DATA_RETENTION_MAX_VALUES.community_moderator_scan_page_size,
      integer: true,
    },
    community_purge_batch_size: {
      description: 'Owned communities settled per final user purge page.',
      minValue: 1,
      maxValue: DATA_RETENTION_MAX_VALUES.community_purge_batch_size,
      integer: true,
    },
    ai_usage_raw_retention_days: {
      description: 'Minimum age of AI provider-call records before folding and deletion.',
      minValue: 180,
      maxValue: DATA_RETENTION_MAX_VALUES.ai_usage_raw_retention_days,
      integer: true,
    },
    ai_rerun_retention_days: {
      description: 'Age in days before retiring durable report and appeal AI rerun outcomes.',
      minValue: 1,
      maxValue: DATA_RETENTION_MAX_VALUES.ai_rerun_retention_days,
      integer: true,
    },
    topic_import_attempt_batch_size: {
      description: 'Topic import attempt rows per retention page.',
      minValue: 1,
      maxValue: DATA_RETENTION_MAX_VALUES.topic_import_attempt_batch_size,
      integer: true,
    },
    moderation_batch_size: {
      description: 'Moderation source rows processed per retention page, plus one lookahead row.',
      minValue: 1,
      maxValue: DATA_RETENTION_MAX_VALUES.moderation_batch_size,
      integer: true,
    },
    moderation_max_batches_per_run: {
      description:
        'Maximum keyset pages each moderation record family examines per job; unfinished families immediately continue in another bounded job.',
      minValue: 1,
      maxValue: DATA_RETENTION_MAX_VALUES.moderation_max_batches_per_run,
      integer: true,
    },
    stripe_left_billing_report_retention_days: {
      description: 'Days to keep deduplication records for second Stripe subscription reports.',
      minValue: 365,
      maxValue: DATA_RETENTION_MAX_VALUES.stripe_left_billing_report_retention_days,
      integer: true,
    },
    ses_bounce_retention_days: {
      description: 'Age in days before folded raw SES bounce and complaint events are deleted.',
      minValue: 1,
      maxValue: DATA_RETENTION_MAX_VALUES.ses_bounce_retention_days,
      integer: true,
    },
    batch_size: {
      description: 'Rows each data retention cleanup deletes per batch.',
      minValue: 1,
      maxValue: DATA_RETENTION_MAX_VALUES.batch_size,
      integer: true,
    },
    max_batches_per_run: {
      description:
        'Maximum batches each data retention cleanup runs per daily job. A cleanup that hits the cap reports more work and resumes on the next run.',
      minValue: 1,
      maxValue: DATA_RETENTION_MAX_VALUES.max_batches_per_run,
      integer: true,
    },
    identity_attempt_retention_months: {
      description: 'Age in calendar months before deleting tombstoned verification attempts.',
      minValue: 84,
      maxValue: DATA_RETENTION_MAX_VALUES.identity_attempt_retention_months,
      integer: true,
    },
    deletion_proof_retention_months: {
      description: 'Age in calendar months before deleting completed account deletion proof.',
      minValue: 36,
      maxValue: DATA_RETENTION_MAX_VALUES.deletion_proof_retention_months,
      integer: true,
    },
    released_hold_retention_months: {
      description: 'Age in calendar months before deleting released account preservation holds.',
      minValue: 36,
      maxValue: DATA_RETENTION_MAX_VALUES.released_hold_retention_months,
      integer: true,
    },
    post_proof_hold_retention_months: {
      description: 'Calendar months to retain a released post proof legal hold.',
      minValue: 1,
      maxValue: DATA_RETENTION_MAX_VALUES.post_proof_hold_retention_months,
      integer: true,
    },
    ai_retention_page_size: {
      description: 'Maximum rows in each persisted AI retention page.',
      minValue: 1,
      maxValue: DATA_RETENTION_MAX_VALUES.ai_retention_page_size,
      integer: true,
    },
    ai_retention_max_pages_per_run: {
      description: 'Maximum persisted AI retention pages in one cleanup run.',
      minValue: 1,
      maxValue: DATA_RETENTION_MAX_VALUES.ai_retention_max_pages_per_run,
      integer: true,
    },
    classifier_retention_days: {
      description:
        'Minimum age in days for retiring completed classifier payloads and result ranges.',
      minValue: 90,
      maxValue: DATA_RETENTION_MAX_VALUES.classifier_retention_days,
      integer: true,
    },
    ...dataRetentionCopyrightFields,
    mcp_call_audit_retention_days: {
      description:
        'Minimum age in days before an MCP audit row can retire. Existing windows are capped at 333 days.',
      minValue: MCP_CALL_AUDIT_RETENTION.minimum,
      maxValue: MCP_CALL_AUDIT_RETENTION.maximum,
      integer: true,
    },
    config_history_retained_revisions_per_key: {
      description:
        'Newest dynamic configuration revisions kept per namespace before older ones past the age cutoff are deleted.',
      minValue: 50,
      maxValue: DATA_RETENTION_MAX_VALUES.config_history_retained_revisions_per_key,
      integer: true,
    },
    agent_prompt_history_retained_revisions_per_community: {
      description:
        'Newest community agent prompt revisions kept per community before older ones past the age cutoff are deleted.',
      minValue: 200,
      maxValue: DATA_RETENTION_MAX_VALUES.agent_prompt_history_retained_revisions_per_community,
      integer: true,
    },
    post_moderation_retention_days: {
      description:
        'Minimum age of a successor before deleting its previous post moderation version, and age before clearing current automated pass evidence.',
      minValue: 90,
      maxValue: DATA_RETENTION_MAX_VALUES.post_moderation_retention_days,
      integer: true,
    },
    long_window_lock_retry_limit: {
      description:
        'Maximum in-run retries when a monthly long-window retention page hits PostgreSQL lock contention.',
      minValue: 1,
      maxValue: DATA_RETENTION_MAX_VALUES.long_window_lock_retry_limit,
      integer: true,
    },
  },
})
