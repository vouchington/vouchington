import { cleanupHistoryFixtureIds } from './history-retention-cleanup.mts'
import { beginTransaction, write } from '@data-stores/psql'
import sql from 'sql-template-strings'
import { onTestFinished } from 'vitest'
import { getMinUuidv7ForDate } from '@modules/utils'
import type { HistoryKind as CleanupHistoryKind } from '../services/data-retention/cleanup-histories.mts'
import { acquireTestPostgresAdvisoryLock } from './postgres-advisory-lock.mts'

type HistoryKind = Exclude<CleanupHistoryKind, 'membership_lineage_bindings'>

/** Serializes every raw-page assertion and its cleanup across dirty-DB forks. */
export function acquireHistoryRetentionSweepTestLock() {
  return acquireTestPostgresAdvisoryLock({ namespace: 1_447_904_068, key: 3644, timeout: '25s' })
}

export async function reserveHistoryRetentionFixtureIds(kind: HistoryKind): Promise<string[]> {
  const lock = await acquireHistoryRetentionSweepTestLock()
  const ids: string[] = []
  onTestFinished(async () => {
    try {
      await cleanupHistoryFixtureIds(kind, ids)
    } finally {
      await lock.release()
    }
  })
  return ids
}

export async function positionHistoryCursorForTest(
  kind: HistoryKind,
  before: Date,
  activeCutoff?: Date,
  activeMonth?: string,
): Promise<void> {
  const cursorId = getMinUuidv7ForDate(before)
  const sweepCutoffId = activeCutoff ? getMinUuidv7ForDate(activeCutoff) : null
  await write(sql`/* positionHistoryCursorForTest */
    INSERT INTO history_retention_cursors (cleanup_name, cursor_id, sweep_cutoff_id, sweep_reference_month_on)
    VALUES (${kind}::history_retention_cleanup_names, ${cursorId}::uuid, ${sweepCutoffId}::uuid, ${activeMonth ?? null}::date)
    ON CONFLICT (cleanup_name) DO UPDATE
      SET cursor_id = EXCLUDED.cursor_id, sweep_cutoff_id = EXCLUDED.sweep_cutoff_id,
        sweep_reference_month_on = EXCLUDED.sweep_reference_month_on, is_sweep_complete = FALSE`)
}

type HistoryCursorSnapshot = {
  cursor_released_at: string | null
  cursor_id: string | null
  sweep_cutoff_id: string | null
  is_sweep_complete: boolean
  sweep_reference_month_on: string | null
} | null

export async function snapshotHistoryCursorForTest(
  kind: CleanupHistoryKind,
): Promise<HistoryCursorSnapshot> {
  const { rows } = await write<
    NonNullable<HistoryCursorSnapshot>
  >(sql`/* snapshotHistoryCursorForTest */
    SELECT cursor_id, cursor_released_at::text, sweep_cutoff_id, is_sweep_complete,
      sweep_reference_month_on::text AS sweep_reference_month_on FROM history_retention_cursors
    WHERE cleanup_name = ${kind}::history_retention_cleanup_names`)
  return rows[0] ?? null
}

export async function restoreHistoryCursorForTest(
  kind: CleanupHistoryKind,
  prior: HistoryCursorSnapshot,
): Promise<void> {
  if (prior === null) {
    await write(sql`/* removeTestHistoryCursor */
      DELETE FROM history_retention_cursors WHERE cleanup_name = ${kind}::history_retention_cleanup_names`)
    return
  }
  await write(sql`/* restoreHistoryCursorForTest */
    INSERT INTO history_retention_cursors (cleanup_name, cursor_id, cursor_released_at, sweep_cutoff_id, is_sweep_complete, sweep_reference_month_on)
    VALUES (${kind}::history_retention_cleanup_names, ${prior.cursor_id}::uuid, ${prior.cursor_released_at}::timestamptz,
      ${prior.sweep_cutoff_id}::uuid, ${prior.is_sweep_complete}, ${prior.sweep_reference_month_on}::date)
    ON CONFLICT (cleanup_name) DO UPDATE SET cursor_id = EXCLUDED.cursor_id,
      cursor_released_at = EXCLUDED.cursor_released_at,
      sweep_cutoff_id = EXCLUDED.sweep_cutoff_id, is_sweep_complete = EXCLUDED.is_sweep_complete,
      sweep_reference_month_on = EXCLUDED.sweep_reference_month_on`)
}

export async function readRemainingHistoryIds(kind: HistoryKind, ids: string[]): Promise<string[]> {
  const queryMap: Record<HistoryKind, () => Promise<{ rows: { id: string }[] }>> = {
    dynamic_configuration_revisions: () =>
      write(sql`/* readRemainingConfigHistoryIds */
        SELECT id FROM dynamic_configuration_revisions WHERE id = ANY(${ids}::uuid[]) ORDER BY id`),
    rss_feed_setting_changes: () =>
      write(sql`/* readRemainingRssSettingHistoryIds */
        SELECT id FROM rss_feed_setting_changes WHERE id = ANY(${ids}::uuid[]) ORDER BY id`),
    fediverse_instance_integration_changes: () =>
      write(sql`/* readRemainingFediverseHistoryIds */
        SELECT id FROM fediverse_instance_integration_changes WHERE id = ANY(${ids}::uuid[]) ORDER BY id`),
    community_agent_prompt_revisions: () =>
      write(sql`/* readRemainingPromptHistoryIds */
        SELECT id FROM community_agent_prompt_revisions WHERE id = ANY(${ids}::uuid[]) ORDER BY id`),
    followed_user_import_requests: () =>
      write(sql`/* readRemainingImportHistoryIds */
        SELECT id FROM user_import_requests WHERE id = ANY(${ids}::uuid[]) ORDER BY id`),
    pending_user_import_requests: () =>
      write(sql`/* readRemainingImportHistoryIds */
        SELECT id FROM user_import_requests WHERE id = ANY(${ids}::uuid[]) ORDER BY id`),
    copyright_trusted_flagger_changes: () =>
      write(sql`/* readRemainingTrustedFlaggerHistoryIds */
        SELECT id FROM copyright_trusted_flagger_changes WHERE id = ANY(${ids}::uuid[]) ORDER BY id`),
    review_dispute_lifecycle_changes: () =>
      write<{ id: string }>(sql`/* listTestReviewDisputeChanges */
        SELECT id FROM review_dispute_lifecycle_changes WHERE id = ANY(${ids}::uuid[]) ORDER BY id`),
    post_revisions: () =>
      write(sql`/* readRemainingPostRevisions */
        SELECT id FROM post_revisions WHERE id = ANY(${ids}::uuid[]) ORDER BY id`),
    topic_revisions: () =>
      write(sql`/* readRemainingTopicRevisions */
        SELECT id FROM topic_revisions WHERE id = ANY(${ids}::uuid[]) ORDER BY id`),
    post_clearance_changes: () =>
      write(sql`/* readRemainingPostClearanceChanges */
        SELECT id FROM post_clearance_changes WHERE id = ANY(${ids}::uuid[]) ORDER BY id`),
    community_post_review_changes: () =>
      write(sql`/* readRemainingCommunityPostReviewChanges */
        SELECT id FROM community_post_review_changes WHERE id = ANY(${ids}::uuid[]) ORDER BY id`),
    ai_usage_records: () =>
      write(sql`/* readRemainingAiUsageRecords */
        SELECT id FROM ai_usage_records WHERE id = ANY(${ids}::uuid[]) ORDER BY id`),
    mcp_call_audit_events: () =>
      write(sql`/* readRemainingMcpCallAuditEvents */
        SELECT id FROM mcp_call_audit_events WHERE id = ANY(${ids}::uuid[]) ORDER BY id`),
    reporting_source_day_events: () =>
      write(sql`/* readRemainingReportingSourceDayEvents */
        SELECT id FROM reporting_source_day_events WHERE id = ANY(${ids}::uuid[]) ORDER BY id`),
    session_referral_attributions: () =>
      write(sql`/* readRemainingSessionReferralAttributions */
        SELECT id FROM session_referral_attributions WHERE id = ANY(${ids}::uuid[]) ORDER BY id`),
    membership_changes: () =>
      write(sql`/* readRemainingMembershipChanges */
        SELECT id FROM membership_changes WHERE id = ANY(${ids}::uuid[]) ORDER BY id`),
    membership_refund_attributions: () =>
      write(sql`/* readRemainingMembershipRefundAttributions */
        SELECT latest_change_id AS id FROM membership_refund_attributions WHERE latest_change_id = ANY(${ids}::uuid[]) ORDER BY latest_change_id`),
  }
  const result = await queryMap[kind]()
  return result.rows.map(row => row.id)
}

export async function readHistoryCursor(kind: HistoryKind): Promise<{
  cursor_id: string | null
  sweep_cutoff_id: string | null
} | null> {
  const { rows } = await write<{
    cursor_id: string | null
    sweep_cutoff_id: string | null
  }>(sql`/* readHistoryCursorForTest */
    SELECT cursor_id, sweep_cutoff_id FROM history_retention_cursors
    WHERE cleanup_name = ${kind}::history_retention_cleanup_names LIMIT 1`)
  return rows[0] ?? null
}

export async function attemptDirectConfigHistoryDelete(id: string): Promise<void> {
  await write(sql`/* attemptDirectConfigHistoryDelete */
    DELETE FROM dynamic_configuration_revisions WHERE id = ${id}`)
}

export async function attemptDirectConfigHistoryUpdate(id: string): Promise<void> {
  await write(sql`/* attemptDirectConfigHistoryUpdate */
    UPDATE dynamic_configuration_revisions SET changes = '{"changed":true}'::jsonb WHERE id = ${id}`)
}

export async function attemptFlaggedConfigHistoryUpdate(id: string): Promise<void> {
  await using query = await beginTransaction()
  await query(
    sql`/* enableFlagForHistoryUpdateTest */ SELECT set_config('app.history_retention_cleanup', 'on', true)`,
  )
  await query(sql`/* attemptFlaggedConfigHistoryUpdate */
    UPDATE dynamic_configuration_revisions SET changes = '{"changed":true}'::jsonb WHERE id = ${id}`)
  await query.commit()
}

export async function attemptDirectTrustedFlaggerHistoryDelete(id: string): Promise<void> {
  await write(sql`/* attemptDirectTrustedFlaggerHistoryDelete */
    DELETE FROM copyright_trusted_flagger_changes WHERE id = ${id}`)
}

export async function attemptDirectTrustedFlaggerHistoryUpdate(id: string): Promise<void> {
  await write(sql`/* attemptDirectTrustedFlaggerHistoryUpdate */
    UPDATE copyright_trusted_flagger_changes SET reason = 'Mutated reason' WHERE id = ${id}`)
}
