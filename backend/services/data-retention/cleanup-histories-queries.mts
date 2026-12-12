import { deleteExpiredOperationalHistory } from './cleanup-operational-history.mts'
import { deleteExpiredContentHistory } from './cleanup-monthly-content-history.mts'
import { deleteExpiredAuditHistory } from './cleanup-monthly-audit-history.mts'
import type { TransactionQuery } from '@data-stores/psql'
import { getMinUuidv7ForDate } from '@modules/utils'
import {
  getAgentPromptHistoryRetainedRevisions,
  getConfigHistoryRetainedRevisions,
} from './history-retained-revisions.mts'
import { getRetentionCutoffDate } from './cleanup-options.mts'
import {
  deleteExpiredMembershipLineageBindings,
  deleteExpiredMembershipRefundAttributions,
} from './cleanup-membership-lineage.mts'
import type { HistoryKind } from './cleanup-histories-candidates.mts'
import { lockTrustedFlaggerChainAccounts } from './cleanup-histories-account-locks.mts'

/** Mutate only candidate ids; per-key probes stop at the owner-approved rank. */
export async function mutatePage(
  query: TransactionQuery,
  kind: HistoryKind,
  ids: string[],
  { date: cutoff, now, noticeBudget }: { date: Date; now: Date; noticeBudget: number },
): Promise<number | { changed: number; scanned: number; deferred: number }> {
  switch (kind) {
    case 'dynamic_configuration_revisions': {
      const retained = getConfigHistoryRetainedRevisions()
      const result = await query(
        `/* deleteOldConfigHistoryPage */
         DELETE FROM dynamic_configuration_revisions AS old
         WHERE old.id = ANY($1::uuid[])
           AND (SELECT count(*) FROM LATERAL (
             SELECT 1 FROM dynamic_configuration_revisions AS newer
             WHERE newer.configuration_key = old.configuration_key AND newer.id > old.id
             ORDER BY newer.id ASC LIMIT $2::int
           ) AS fixed_probe) = $2::int`,
        [ids, retained],
      )
      return result.rowCount ?? 0
    }
    case 'rss_feed_setting_changes': {
      const result = await query(
        `/* deleteOldRssSettingHistoryPage */
         DELETE FROM rss_feed_setting_changes AS old
         WHERE old.id = ANY($1::uuid[])
           AND (
             SELECT newer.id FROM rss_feed_setting_changes AS newer
             WHERE newer.rss_feed_id = old.rss_feed_id
               AND newer.change_type = old.change_type AND newer.id > old.id
             ORDER BY newer.id ASC LIMIT 1
           ) < $2::uuid`,
        [ids, getMinUuidv7ForDate(cutoff)],
      )
      return result.rowCount ?? 0
    }
    case 'fediverse_instance_integration_changes': {
      const result = await query(
        `/* deleteOldFediverseHistoryPage */
         DELETE FROM fediverse_instance_integration_changes AS old
         WHERE old.id = ANY($1::uuid[])
           AND (
             SELECT newer.id FROM fediverse_instance_integration_changes AS newer
             WHERE newer.topic_id = old.topic_id AND newer.id > old.id
             ORDER BY newer.id ASC LIMIT 1
           ) < $2::uuid`,
        [ids, getMinUuidv7ForDate(cutoff)],
      )
      return result.rowCount ?? 0
    }
    case 'community_agent_prompt_revisions': {
      const retained = getAgentPromptHistoryRetainedRevisions()
      const result = await query(
        `/* deleteOldPromptHistoryPage */
         DELETE FROM community_agent_prompt_revisions AS old
         WHERE old.id = ANY($1::uuid[])
           AND (SELECT count(*) FROM LATERAL (
             SELECT 1 FROM community_agent_prompt_revisions AS newer
             WHERE newer.community_id = old.community_id AND newer.id > old.id
             ORDER BY newer.id ASC LIMIT $2::int
           ) AS fixed_probe) = $2::int`,
        [ids, retained],
      )
      return result.rowCount ?? 0
    }
    case 'followed_user_import_requests': {
      const result = await query(
        `/* deleteFollowedImportHistoryPage */
         DELETE FROM user_import_requests
         WHERE id = ANY($1::uuid[])
           AND followed_at IS NOT NULL AND followed_at < $2::timestamptz`,
        [ids, getRetentionCutoffDate(90, cutoff)],
      )
      return result.rowCount ?? 0
    }
    case 'pending_user_import_requests': {
      const result = await query(
        `/* deletePendingImportHistoryPage */
         DELETE FROM user_import_requests
         WHERE id = ANY($1::uuid[]) AND followed_at IS NULL
           AND id < $2::uuid`,
        [ids, getMinUuidv7ForDate(cutoff)],
      )
      return result.rowCount ?? 0
    }
    case 'post_revisions':
    case 'topic_revisions':
    case 'post_clearance_changes':
    case 'community_post_review_changes':
      return deleteExpiredContentHistory(query, kind, ids, cutoff)
    case 'membership_changes':
    case 'review_dispute_lifecycle_changes':
      return deleteExpiredAuditHistory(query, kind, ids, cutoff, now, noticeBudget)
    case 'ai_usage_records':
    case 'mcp_call_audit_events':
    case 'reporting_source_day_events':
    case 'session_referral_attributions':
      return deleteExpiredOperationalHistory(query, kind, ids, cutoff, now)
    case 'membership_refund_attributions':
      return deleteExpiredMembershipRefundAttributions(query, ids, cutoff)
    case 'membership_lineage_bindings':
      return deleteExpiredMembershipLineageBindings(query, ids, cutoff)
    case 'copyright_trusted_flagger_changes': {
      // Flagger rows are locked first, so a chain's actor set is stable; a chain whose actors exceed the read's bound waits.
      const lockedAccountIds = await lockTrustedFlaggerChainAccounts(query, ids)
      const result = await query(
        `/* deleteOldTrustedFlaggerHistoryPage */
         WITH RECURSIVE eligible AS (
           SELECT old.id, old.copyright_trusted_flagger_id,
             old.previous_copyright_trusted_flagger_change_id
           FROM copyright_trusted_flagger_changes AS old
           JOIN copyright_trusted_flaggers AS flagger
             ON flagger.id = old.copyright_trusted_flagger_id
           JOIN copyright_trusted_flagger_changes AS successor
             ON successor.copyright_trusted_flagger_id = old.copyright_trusted_flagger_id
            AND successor.previous_copyright_trusted_flagger_change_id = old.id
           WHERE old.id = ANY($1::uuid[])
             AND successor.id < $2::uuid
             AND (flagger.user_id IS NULL OR flagger.user_id = ANY($3::uuid[]))
             AND NOT EXISTS (
               SELECT 1 FROM copyright_trusted_flagger_changes AS unlocked_row
               WHERE unlocked_row.copyright_trusted_flagger_id = old.copyright_trusted_flagger_id
                 AND NOT (unlocked_row.changed_by_id = ANY($3::uuid[]))
             )
             AND NOT EXISTS (
               SELECT 1 FROM user_legal_preservation_holds AS preservation_hold
               WHERE preservation_hold.account_user_id = flagger.user_id
                 AND preservation_hold.released_at IS NULL
             )
             AND NOT EXISTS (
               SELECT 1 FROM copyright_trusted_flagger_changes AS chain_row
               JOIN user_legal_preservation_holds AS preservation_hold
                 ON preservation_hold.account_user_id = chain_row.changed_by_id
                AND preservation_hold.released_at IS NULL
               WHERE chain_row.copyright_trusted_flagger_id = old.copyright_trusted_flagger_id
             )
         ),
         deletable_prefix AS (
           SELECT id, copyright_trusted_flagger_id
           FROM eligible
           WHERE previous_copyright_trusted_flagger_change_id IS NULL
           UNION ALL
           SELECT next_row.id, next_row.copyright_trusted_flagger_id
           FROM eligible AS next_row
           JOIN deletable_prefix AS prior
             ON prior.copyright_trusted_flagger_id = next_row.copyright_trusted_flagger_id
            AND next_row.previous_copyright_trusted_flagger_change_id = prior.id
         )
         DELETE FROM copyright_trusted_flagger_changes AS target
         USING deletable_prefix
         WHERE target.id = deletable_prefix.id
           AND target.id = ANY($1::uuid[])`,
        [ids, getMinUuidv7ForDate(cutoff), lockedAccountIds],
      )
      return result.rowCount ?? 0
    }
  }
}
