import { beginBoundedTransaction, write } from '@data-stores/psql'
import type { QueryExecutor, TransactionQuery } from '@data-stores/psql/types'
import { getMinUuidv7ForDate } from '@modules/utils'
import sql from 'sql-template-strings'
import {
  eraseCopyrightEmailIntakeEvidence,
  markUnlinkedCopyrightEmailIntakeErased,
  retireErasedCopyrightEmailIntakeDeliveries,
} from './operational-retention-email-intake-page.mts'
import { copyrightUnlinkedEmailErasureEligibility } from './operational-retention-email-intake-operations.mts'

const DAY_MS = 24 * 60 * 60 * 1000

export async function sweepUnlinkedCopyrightEmailIntakes(options: {
  now?: Date
  retentionDays: number
  childLimit: number
  maxBatches: number
  intakeIds?: readonly string[]
  queryAfterStorage?: (transaction: TransactionQuery) => QueryExecutor
}): Promise<{ scanned: number; erased: number; hasMore: boolean }> {
  const now = options.now ?? new Date()
  const cutoff = new Date(now.getTime() - options.retentionDays * DAY_MS)
  const cutoffId = getMinUuidv7ForDate(cutoff)
  const candidates = sql`/* scanUnlinkedCopyrightEmailIntakes */
    SELECT intake.id FROM copyright_notice_email_intakes intake
    WHERE intake.id < ${cutoffId} AND `.append(copyrightUnlinkedEmailErasureEligibility(cutoff))
  if (options.intakeIds) candidates.append(sql` AND intake.id = ANY(${options.intakeIds}::uuid[])`)
  const { rows } = await write<{ id: string }>(
    candidates.append(sql` ORDER BY intake.id LIMIT ${options.maxBatches + 1}`),
  )
  let erased = 0
  let hasMore = rows.length > options.maxBatches
  for (const { id } of rows.slice(0, options.maxBatches)) {
    // oxlint-disable-next-line no-await-in-loop -- Commit the privacy fence for one intake before touching its external evidence.
    const result = await eraseOneIntake(id, cutoff, options) // no-mistakes-disable-line query-reached-per-item: each bounded intake page commits its replay fence before erasing external evidence
    if (result.erased) erased += 1
    if (!result.complete) hasMore = true
  }
  return { scanned: Math.min(rows.length, options.maxBatches), erased, hasMore }
}

async function eraseOneIntake(
  intakeId: string,
  cutoff: Date,
  options: {
    childLimit: number
    queryAfterStorage?: (transaction: TransactionQuery) => QueryExecutor
  },
): Promise<{ erased: boolean; complete: boolean }> {
  await using transaction = await beginBoundedTransaction({
    connectionTimeoutMs: 5_000,
    statementTimeoutMs: 20_000,
  })
  const erased = await markUnlinkedCopyrightEmailIntakeErased(transaction, intakeId, cutoff)
  await transaction.commit()
  if (!erased) return { erased, complete: true }
  await retireErasedCopyrightEmailIntakeDeliveries(intakeId)
  const complete = await eraseCopyrightEmailIntakeEvidence(
    intakeId,
    options.childLimit,
    options.queryAfterStorage,
  )
  return { erased, complete }
}
