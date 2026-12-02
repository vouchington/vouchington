import type { QueryExecutor, TransactionQuery } from '@data-stores/psql/types'
import sql from 'sql-template-strings'
import { drainCopyrightEmailAncestorOwnership } from './email-ancestor-live-ownership.mts'
import { retireCopyrightIntakeDeliveries } from './delivery-live-source.mts'
import { hideCopyrightStaffEmailQueueIntakesSql } from './staff-email-queue-writes.mts'
import {
  deleteChildPage,
  eraseStorage,
  copyrightEmailIntakeErasureEligibilitySql,
} from './operational-retention-email-intake-operations.mts'

export async function eraseIntakePage(
  transaction: TransactionQuery,
  intakeId: string,
  cutoff: Date,
  childLimit: number,
  queryAfterStorage?: (transaction: TransactionQuery) => QueryExecutor,
): Promise<{ complete: boolean; erased: boolean; failure?: unknown }> {
  const { rows } = await transaction<{
    raw_storage_object_id: string | null
    erased_at: Date | null
  }>(
    sql`/* inspectUnlinkedCopyrightEmailIntake */
      SELECT intake.raw_storage_object_id, receipt.erased_at
      FROM copyright_notice_email_intakes intake
      JOIN copyright_notice_email_intake_receipts receipt ON receipt.id = intake.id
      WHERE intake.id = ${intakeId}`,
  )
  const source = rows[0]
  if (!source) return { complete: true, erased: false }
  await transaction(sql`/* enableUnlinkedCopyrightEmailRetention */
    SELECT set_config('app.copyright_retention_erasure', 'on', true),
      set_config('app.copyright_operational_retention', 'on', true),
      set_config('app.copyright_unlinked_email_erasure_id', ${intakeId}, true)`)
  // Commit the replay fence on its own bounded tick before any irreversible S3 call.
  // A process crash or later database failure cannot make partly erased evidence admissible.
  if (source.erased_at === null) {
    const { rows: marked } = await transaction(
      sql`/* markUnlinkedCopyrightEmailReceiptErased */
      WITH changed_intakes AS (
      UPDATE copyright_notice_email_intake_receipts
      SET erased_at = CURRENT_TIMESTAMP
      WHERE id = ${intakeId} AND erased_at IS NULL
        AND review_decision IS DISTINCT FROM 'approved'
        AND (reviewed_at IS NULL OR reviewed_at <= ${cutoff})
        AND id = (`
        .append(copyrightEmailIntakeErasureEligibilitySql(intakeId, cutoff))
        .append(sql`)
      RETURNING id
      )`)
        .append(hideCopyrightStaffEmailQueueIntakesSql()),
    )
    if (marked.length === 0) return { complete: true, erased: false }
  }
  await retireCopyrightIntakeDeliveries(transaction, intakeId)
  if (source.erased_at === null) return { complete: false, erased: true }
  let storage: Awaited<ReturnType<typeof eraseStorage>>
  try {
    storage = await eraseStorage(transaction, intakeId, source.raw_storage_object_id, childLimit)
  } catch (err) {
    if (['40001', '40P01'].includes((err as { code?: string } | null)?.code ?? '')) throw err
    // S3 can delete some versions while refusing others. Commit the replay fence even then;
    // the live pointer remains owned by the next bounded retry.
    return { complete: false, erased: true, failure: err }
  }
  if (!storage.complete) {
    return { complete: false, erased: true }
  }
  let remaining = childLimit - storage.scanned
  if (remaining === 0) return { complete: false, erased: true }
  const childQuery = queryAfterStorage?.(transaction) ?? transaction
  const children = [
    'copyright_notice_email_intake_recommendations',
    'copyright_notice_email_intake_attachments',
    'copyright_notice_email_intake_parses',
  ] as const
  for (const table of children) {
    if (remaining === 0) return { complete: false, erased: true }
    // oxlint-disable-next-line no-await-in-loop -- each FK child must be deleted before its parent.
    remaining -= await deleteChildPage(childQuery, intakeId, remaining, table)
  }
  if (remaining === 0) return { complete: false, erased: true }
  remaining -= await drainCopyrightEmailAncestorOwnership(
    transaction,
    intakeId,
    'reply',
    remaining,
    'case',
  )
  if (remaining === 0) return { complete: false, erased: true }
  remaining -= await drainCopyrightEmailAncestorOwnership(
    transaction,
    intakeId,
    'ancestor',
    remaining,
    'case',
  )
  if (remaining === 0) return { complete: false, erased: true }
  remaining -= await deleteChildPage(
    transaction,
    intakeId,
    remaining,
    'copyright_notice_email_thread_references',
  )
  if (remaining === 0) return { complete: false, erased: true }
  const { rows: links } = await transaction(sql`/* drainErasedCopyrightEmailIntakeLink */
    WITH removed AS (
      DELETE FROM copyright_notice_email_intake_notice_links
      WHERE live_intake_id = ${intakeId} AND correspondence_action = 'pending'
      RETURNING id
    ), detached AS (
      UPDATE copyright_notice_email_intake_notice_links
      SET live_intake_id = NULL, matched_token_id = NULL
      WHERE live_intake_id = ${intakeId} AND correspondence_action IN ('admitted', 'rejected')
      RETURNING id
    ) SELECT id FROM removed UNION ALL SELECT id FROM detached`)
  if (links.length === remaining) return { complete: false, erased: true }
  return { complete: await deleteUnlinkedIntake(transaction, intakeId), erased: true }
}

const liveIntakeChildConstraints = new Set([
  'fk_copyright_email_ancestors__live_reply',
  'fk_copyright_email_ancestors__live_ancestor',
  'fk_copyright_email_links__live_intake',
  'fk_copyright_delivery__live_intake',
  'fk_copyright_notice_email_intake_parses__intake',
  'fk_copyright_notice_email_intake_attachments__intake',
  'fk_copyright_email_recommendations__live_intake',
  'fk_copyright_notice_email_thread_references__intake',
])

async function deleteUnlinkedIntake(
  transaction: TransactionQuery,
  intakeId: string,
): Promise<boolean> {
  await transaction(
    sql`/* beginUnlinkedCopyrightEmailIntakeDelete */ SAVEPOINT delete_unlinked_email_intake`,
  )
  try {
    await transaction(sql`/* deleteUnlinkedCopyrightEmailIntake */
      DELETE FROM copyright_notice_email_intakes WHERE id = ${intakeId}`)
  } catch (err) {
    const failure = err as { code?: string; constraint?: string } | null
    if (
      (failure?.code !== '23001' && failure?.code !== '23503') ||
      !liveIntakeChildConstraints.has(failure.constraint ?? '')
    )
      throw err
    // A child won the FK race. Keep this intake at the cursor and commit the work already done.
    await transaction(sql`/* rollbackUnlinkedCopyrightEmailIntakeDelete */
      ROLLBACK TO SAVEPOINT delete_unlinked_email_intake`)
    return false
  }
  return true
}
