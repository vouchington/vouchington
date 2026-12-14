import { beginTransaction } from '@data-stores/psql'
import { getMinUuidv7ForDate } from '@modules/utils'
import sql, { type SQLStatement } from 'sql-template-strings'
import {
  deleteExpiredCopyrightGuestCapabilities,
  lockCopyrightGuestCapabilityCases,
} from './operational-retention-guest-capabilities.mts'

type SweepKind = 'guest_capabilities' | 'email_recommendation_outputs'
type SweepResult = { scanned: number; deleted: number; hasMore: boolean }

const DAY_MS = 86_400_000

/** Cap the raw index walk before testing links or locking any capabilities. */
export function copyrightOperationalPageStatement(
  kind: SweepKind,
  after: string | null,
  upperBound: string,
  cutoffId: string,
  batchSize: number,
  recordIds?: readonly string[],
): SQLStatement {
  const statement: SQLStatement =
    kind === 'guest_capabilities'
      ? sql`/* scanCopyrightOperationalRetentionPage */ SELECT id FROM copyright_notice_guest_capabilities WHERE `
      : sql`/* scanCopyrightUnreviewedEmailOutputs */
        SELECT id FROM copyright_notice_email_intake_recommendation_identities
        WHERE structured_output_ciphertext IS NOT NULL AND NOT is_retained_for_review AND `
  statement.append(sql`id > COALESCE(${after}::uuid, '00000000-0000-0000-0000-000000000000'::uuid)
      AND id < LEAST(${upperBound}::uuid, ${cutoffId}::uuid)`)
  if (recordIds !== undefined) statement.append(sql` AND id = ANY(${recordIds}::uuid[])`)
  statement.append(sql`
      ORDER BY id LIMIT ${batchSize}`)
  return statement
}

async function sweepPage(
  kind: SweepKind,
  batchSize: number,
  cutoffId: string,
  cutoff: Date,
  recordIds?: readonly string[],
): Promise<SweepResult> {
  await using transaction = await beginTransaction()
  await transaction(sql`/* seedCopyrightOperationalRetentionCursor */
    INSERT INTO copyright_notice_operational_retention_cursors (kind)
    VALUES (${kind}::copyright_notice_operational_retention_kinds) ON CONFLICT DO NOTHING`)
  const { rows: cursorRows } = await transaction<{
    cursor_record_id: string | null
    sweep_upper_bound_record_id: string | null
    version: string
  }>(sql`/* readCopyrightOperationalRetentionCursor */
    SELECT cursor_record_id, sweep_upper_bound_record_id, xmin::text AS version
    FROM copyright_notice_operational_retention_cursors
    WHERE kind = ${kind}::copyright_notice_operational_retention_kinds`)
  const cursor = cursorRows[0]!
  const upperBound = cursor.sweep_upper_bound_record_id ?? cutoffId
  const statement = copyrightOperationalPageStatement(
    kind,
    cursor.cursor_record_id,
    upperBound,
    cutoffId,
    batchSize,
    recordIds,
  )
  const { rows: rawRows } = await transaction<{ id: string }>(statement)
  const rawIds = rawRows.map(row => row.id)
  const hasMore = rawIds.length === batchSize
  // Compare the row version so a completed pass cannot make a stale page current again.
  // The winning page commits its deletion and cursor together.
  const { rowCount: advanced } =
    await transaction(sql`/* advanceCopyrightOperationalRetentionCursor */
    UPDATE copyright_notice_operational_retention_cursors
    SET cursor_record_id = ${hasMore ? rawIds.at(-1)! : null}::uuid,
      sweep_upper_bound_record_id = ${hasMore ? upperBound : null}::uuid
    WHERE kind = ${kind}::copyright_notice_operational_retention_kinds
      AND xmin::text = ${cursor.version}`)
  if (advanced === 0) return { scanned: 0, deleted: 0, hasMore: false }

  let ids = rawIds
  if (kind === 'guest_capabilities' && rawIds.length > 0) {
    await lockCopyrightGuestCapabilityCases(transaction, rawIds)
    // lock-reason: prevents: retention waiting on capability writers that still need to finish case clock or legal history writes; writer: revokeCopyrightGuestCapability and appendCopyrightGuestFiling.
    // Only probe the capped page. A busy capability is revisited in the next pass.
    const { rows: lockedRows } = await transaction<{ id: string }>(
      sql`/* lockCopyrightOperationalRetentionPage */
        SELECT id FROM copyright_notice_guest_capabilities
        WHERE id = ANY(${rawIds}::uuid[]) FOR UPDATE SKIP LOCKED`,
    )
    ids = lockedRows.map(row => row.id)
  }
  let deleted = 0
  if (ids.length > 0) {
    await transaction(sql`/* enableCopyrightOperationalRetention */
      SET LOCAL app.copyright_operational_retention = 'on'`)
    if (kind === 'guest_capabilities') {
      deleted = await deleteExpiredCopyrightGuestCapabilities(transaction, ids, cutoff)
    } else {
      // Unlinked intakes follow source erasure. Recheck selection on the row being updated.
      const { rowCount } = await transaction(sql`/* eraseExpiredLinkedCopyrightEmailOutputs */
        UPDATE copyright_notice_email_intake_recommendation_identities recommendation
        SET structured_output_ciphertext = NULL
        WHERE recommendation.id = ANY(${ids}::uuid[])
          AND recommendation.structured_output_ciphertext IS NOT NULL
          AND NOT recommendation.is_retained_for_review
          AND recommendation.completed_at < ${cutoff}
          AND EXISTS (
            SELECT 1 FROM copyright_notice_email_intakes intake
            WHERE intake.id = recommendation.copyright_notice_email_intake_id
              AND intake.copyright_notice_id IS NOT NULL
          )
        RETURNING recommendation.id`)
      deleted = rowCount ?? 0
    }
  }
  await transaction.commit()
  return { scanned: rawIds.length, deleted, hasMore }
}

/** Each pass scans bounded UUIDv7 pages, including retained/latest rows, and resumes next tick. */
export async function sweepCopyrightOperationalRetention(
  kind: SweepKind,
  options: {
    now?: Date
    retentionDays: number
    batchSize: number
    maxBatches: number
    recordIds?: readonly string[]
  },
): Promise<SweepResult> {
  const now = options.now ?? new Date()
  const cutoff = new Date(now.getTime() - options.retentionDays * DAY_MS)
  const cutoffId = getMinUuidv7ForDate(cutoff)
  let scanned = 0
  let deleted = 0
  let hasMore = false
  // oxlint-disable no-await-in-loop -- the committed cursor determines the next page.
  for (let batch = 0; batch < options.maxBatches; batch += 1) {
    // no-mistakes-disable-next-line query-reached-per-item: each bounded transaction commits the cursor for the next page.
    const page = await sweepPage(kind, options.batchSize, cutoffId, cutoff, options.recordIds)
    scanned += page.scanned
    deleted += page.deleted
    hasMore = page.hasMore
    if (!hasMore) break
  }
  // oxlint-enable no-await-in-loop
  return { scanned, deleted, hasMore }
}
