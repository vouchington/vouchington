import { beginTransaction } from '@data-stores/psql'
import sql from 'sql-template-strings'
import type { HistoryKind } from '../services/data-retention/cleanup-histories.mts'

export async function cleanupHistoryFixtureIds(kind: HistoryKind, ids: string[]): Promise<void> {
  if (ids.length === 0) return
  await using query = await beginTransaction()
  await query(
    sql`/* allowTestHistoryRetentionCleanup */ SELECT set_config('app.history_retention_cleanup', 'on', true)`,
  )
  switch (kind) {
    case 'dynamic_configuration_revisions':
      await query(
        sql`/* cleanTestConfigHistory */ DELETE FROM dynamic_configuration_revisions WHERE id = ANY(${ids}::uuid[])`,
      )
      break
    case 'rss_feed_setting_changes':
      await query(
        sql`/* cleanTestRssSettingHistory */ DELETE FROM rss_feed_setting_changes WHERE id = ANY(${ids}::uuid[])`,
      )
      break
    case 'fediverse_instance_integration_changes':
      await query(
        sql`/* cleanTestFediverseHistory */ DELETE FROM fediverse_instance_integration_changes WHERE id = ANY(${ids}::uuid[])`,
      )
      break
    case 'community_agent_prompt_revisions':
      await query(
        sql`/* cleanTestPromptHistory */ DELETE FROM community_agent_prompt_revisions WHERE id = ANY(${ids}::uuid[])`,
      )
      break
    case 'followed_user_import_requests':
    case 'pending_user_import_requests':
      await query(
        sql`/* cleanTestImportHistory */ DELETE FROM user_import_requests WHERE id = ANY(${ids}::uuid[])`,
      )
      break
    case 'copyright_trusted_flagger_changes':
      await query(
        sql`/* cleanTestTrustedFlaggerHistory */ DELETE FROM copyright_trusted_flagger_changes WHERE id = ANY(${ids}::uuid[])`,
      )
      break
    case 'review_dispute_lifecycle_changes':
      await query(
        sql`/* cleanTestReviewDisputeChanges */ DELETE FROM review_dispute_lifecycle_changes WHERE id = ANY(${ids}::uuid[])`,
      )
      break
    case 'post_revisions':
      await query(sql`/* cleanTestPostRevisions */
        DELETE FROM post_revisions WHERE id = ANY(${ids}::uuid[])`)
      break
    case 'topic_revisions':
      await query(sql`/* cleanTestTopicRevisions */
        DELETE FROM topic_revisions WHERE id = ANY(${ids}::uuid[])`)
      break
    case 'post_clearance_changes':
      await query(sql`/* cleanTestPostClearanceChanges */
        DELETE FROM post_clearance_changes WHERE id = ANY(${ids}::uuid[])`)
      break
    case 'community_post_review_changes':
      await query(sql`/* cleanTestCommunityPostReviewChanges */
        DELETE FROM community_post_review_changes WHERE id = ANY(${ids}::uuid[])`)
      break
    case 'ai_usage_records':
      await query(sql`/* cleanTestAiUsageRecords */
        DELETE FROM ai_usage_records WHERE id = ANY(${ids}::uuid[])`)
      break
    case 'mcp_call_audit_events':
      await query(sql`/* cleanTestMcpCallAuditEvents */
        DELETE FROM mcp_call_audit_events WHERE id = ANY(${ids}::uuid[])`)
      break
    case 'reporting_source_day_events':
      await query(sql`/* cleanTestReportingSourceDayEvents */
        DELETE FROM reporting_source_day_events WHERE id = ANY(${ids}::uuid[])`)
      break
    case 'session_referral_attributions':
      await query(sql`/* cleanTestSessionReferralAttributions */
        DELETE FROM session_referral_attributions WHERE id = ANY(${ids}::uuid[])`)
      break
    case 'membership_changes':
      await query(
        sql`/* cleanTestMembershipChanges */ DELETE FROM membership_changes WHERE id = ANY(${ids}::uuid[])`,
      )
      break
    case 'membership_lineage_bindings':
      await query(
        sql`/* cleanTestMembershipLineageBindings */ DELETE FROM membership_lineage_bindings WHERE id = ANY(${ids}::uuid[])`,
      )
      break
    case 'membership_refund_attributions':
      await query(
        sql`/* cleanTestMembershipRefundAttributions */ DELETE FROM membership_refund_attributions WHERE latest_change_id = ANY(${ids}::uuid[])`,
      )
      break
  }
  await query.commit()
}
