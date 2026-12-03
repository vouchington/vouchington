import { beginTransaction, write } from '@data-stores/psql'
import sql from 'sql-template-strings'
import { onTestFinished } from 'vitest'
import { getMinUuidv7ForDate } from '@modules/utils'
import type { HistoryKind } from '../services/data-retention/cleanup-histories.mts'
import { acquireTestPostgresAdvisoryLock } from './postgres-advisory-lock.mts'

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

export async function positionHistoryCursorForTest(kind: HistoryKind, before: Date): Promise<void> {
  const cursorId = getMinUuidv7ForDate(before)
  await write(sql`/* positionHistoryCursorForTest */
    INSERT INTO history_retention_cursors (cleanup_name, cursor_id)
    VALUES (${kind}::history_retention_cleanup_names, ${cursorId}::uuid)
    ON CONFLICT (cleanup_name) DO UPDATE
      SET cursor_id = EXCLUDED.cursor_id, sweep_cutoff_id = NULL, is_sweep_complete = FALSE`)
}

type HistoryCursorSnapshot = {
  cursor_id: string | null
  sweep_cutoff_id: string | null
  is_sweep_complete: boolean
} | null

export async function snapshotHistoryCursorForTest(
  kind: HistoryKind,
): Promise<HistoryCursorSnapshot> {
  const { rows } = await write<
    NonNullable<HistoryCursorSnapshot>
  >(sql`/* snapshotHistoryCursorForTest */
    SELECT cursor_id, sweep_cutoff_id, is_sweep_complete FROM history_retention_cursors
    WHERE cleanup_name = ${kind}::history_retention_cleanup_names`)
  return rows[0] ?? null
}

export async function restoreHistoryCursorForTest(
  kind: HistoryKind,
  prior: HistoryCursorSnapshot,
): Promise<void> {
  if (prior === null) {
    await write(sql`/* removeTestHistoryCursor */
      DELETE FROM history_retention_cursors WHERE cleanup_name = ${kind}::history_retention_cleanup_names`)
    return
  }
  await write(sql`/* restoreHistoryCursorForTest */
    INSERT INTO history_retention_cursors (cleanup_name, cursor_id, sweep_cutoff_id, is_sweep_complete)
    VALUES (${kind}::history_retention_cleanup_names, ${prior.cursor_id}::uuid,
      ${prior.sweep_cutoff_id}::uuid, ${prior.is_sweep_complete})
    ON CONFLICT (cleanup_name) DO UPDATE SET cursor_id = EXCLUDED.cursor_id,
      sweep_cutoff_id = EXCLUDED.sweep_cutoff_id, is_sweep_complete = EXCLUDED.is_sweep_complete`)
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
    membership_change_replay_keys: () =>
      write(sql`/* readRemainingMembershipChangeReplayKeys */
        SELECT id FROM membership_change_replay_keys WHERE id = ANY(${ids}::uuid[]) ORDER BY id`),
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

/** Remove only a test's synthetic rows, including immutable histories. */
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
    case 'membership_change_replay_keys':
      await query(
        sql`/* cleanTestMembershipChangeReplayKeys */ DELETE FROM membership_change_replay_keys WHERE id = ANY(${ids}::uuid[])`,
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
