import { beginBoundedTransaction } from '../setup.mts'
import type { QueryExecutor } from '../types.mts'
import { parseClassifierPartitionRange } from './classifier-partition-range.mts'
import { getPartitionDropAgeRefusal } from './partition-drop-guard.mts'
import type { RequestRangeInput } from './operator-user-data-request-partitions.mts'
import {
  ATTEMPTS,
  REQUESTS,
  TABLES,
  readChildren,
  assertDefaults,
  attachedRangeCount,
} from './operator-user-data-request-catalog.mts'

const transactionBudget = { connectionTimeoutMs: 5_000, statementTimeoutMs: 15_000 }

/** Refuse retirement until every request is terminal and aged, with no export artifact or attempt key. */
export async function retireUserDataRequestRange(input: RequestRangeInput): Promise<void> {
  const range = parseClassifierPartitionRange(input)
  const candidate = {
    table: REQUESTS,
    partition: `${REQUESTS}__${range.nameSuffix}`,
    upperBound: range.toDate,
  }
  const refusal = getPartitionDropAgeRefusal(candidate, { minimumRetentionDays: 30 }, new Date())
  if (refusal) throw new Error(`Request history range retirement refused: ${refusal}`)
  {
    await using preflight = await beginBoundedTransaction(transactionBudget)
    await preflight('/* retireUserDataRequestRange:readOnly */ SET TRANSACTION READ ONLY')
    await preflight(`/* retireUserDataRequestRange:lockBudget */ SET LOCAL lock_timeout = '2000ms'`)
    if (!(await hasRetirableRange(preflight, range))) return
    await assertNoAttemptKeys(preflight, `${ATTEMPTS}__${range.nameSuffix}`)
    await assertRequestChildRetirable(preflight, `${REQUESTS}__${range.nameSuffix}`, new Date())
    await preflight.commit()
  }
  await using query = await beginBoundedTransaction(transactionBudget)
  await guardAndRetireUserDataRequestRange(query, input, new Date())
  await query.commit()
}

export async function guardAndRetireUserDataRequestRange(
  query: QueryExecutor,
  input: RequestRangeInput,
  referenceDate: Date,
): Promise<void> {
  const range = parseClassifierPartitionRange(input)
  const candidate = {
    table: REQUESTS,
    partition: `${REQUESTS}__${range.nameSuffix}`,
    upperBound: range.toDate,
  }
  await query(`/* retireUserDataRequestRange:lockBudget */ SET LOCAL lock_timeout = '2000ms'`)
  if (!(await hasRetirableRange(query, range))) return
  const refusal = getPartitionDropAgeRefusal(candidate, { minimumRetentionDays: 30 }, referenceDate)
  if (refusal) throw new Error(`Request history range retirement refused: ${refusal}`)
  const requestChild = `${REQUESTS}__${range.nameSuffix}`
  const attemptChild = `${ATTEMPTS}__${range.nameSuffix}`
  // DETACH drains writers. A refusal rolls back every DDL statement in this transaction.
  await retireAttemptChild(query, attemptChild)
  await retireRequestChild(query, requestChild, referenceDate)
}

async function hasRetirableRange(
  query: QueryExecutor,
  range: ReturnType<typeof parseClassifierPartitionRange>,
): Promise<boolean> {
  const children = await readChildren(query, range.nameSuffix)
  assertDefaults(children)
  const attached = attachedRangeCount(children, range.nameSuffix, range.fromId, range.toId)
  if (attached === 0) return false
  if (attached !== TABLES.length) throw new Error('Request history range is only partly attached')
  return true
}

async function retireAttemptChild(query: QueryExecutor, attemptChild: string): Promise<void> {
  await query(`/* retireUserDataRequestRange:detachAttempts */
    ALTER TABLE ${ATTEMPTS} DETACH PARTITION ${attemptChild}`)
  await guardAndDropAttemptChild(query, attemptChild)
}

async function guardAndDropAttemptChild(query: QueryExecutor, attemptChild: string): Promise<void> {
  await assertNoAttemptKeys(query, attemptChild)
  await query(`/* retireUserDataRequestRange:dropAttempts */ DROP TABLE ${attemptChild}`)
}

async function retireRequestChild(
  query: QueryExecutor,
  requestChild: string,
  referenceDate: Date,
): Promise<void> {
  await query(`/* retireUserDataRequestRange:detachRequests */
    ALTER TABLE ${REQUESTS} DETACH PARTITION ${requestChild}`)
  await guardAndDropRequestChild(query, requestChild, referenceDate)
}

async function guardAndDropRequestChild(
  query: QueryExecutor,
  requestChild: string,
  referenceDate: Date,
): Promise<void> {
  await assertRequestChildRetirable(query, requestChild, referenceDate)
  await query(`/* retireUserDataRequestRange:dropRequests */ DROP TABLE ${requestChild}`)
}

async function assertRequestChildRetirable(
  query: QueryExecutor,
  requestChild: string,
  referenceDate: Date,
): Promise<void> {
  const cutoff = new Date(referenceDate.getTime() - 30 * 86_400_000)
  const { rows: unfinished } = await query(`/* retireUserDataRequestRange:unfinished */
    SELECT id FROM ${requestChild}
    WHERE completed_at IS NULL AND failed_at IS NULL ORDER BY id LIMIT 1`)
  if (unfinished.length) throw new Error('Request history range contains an unfinished export')
  const { rows: recent } = await query(
    `/* retireUserDataRequestRange:recent */
    SELECT id FROM ${requestChild}
    WHERE (completed_at IS NOT NULL OR failed_at IS NOT NULL)
      AND COALESCE(completed_at, failed_at) >= $1::timestamptz
    ORDER BY COALESCE(completed_at, failed_at), id LIMIT 1`,
    [cutoff],
  )
  if (recent.length) throw new Error('Request history range contains a recent terminal export')
  const { rows: artifacts } = await query(`/* retireUserDataRequestRange:artifacts */
    SELECT id FROM ${requestChild} WHERE s3_key IS NOT NULL ORDER BY id LIMIT 1`)
  if (artifacts.length) throw new Error('Request history range retains an S3 object key')
}

async function assertNoAttemptKeys(query: QueryExecutor, attemptChild: string): Promise<void> {
  const { rows: attempts } = await query(`/* retireUserDataRequestRange:attempts */
    SELECT request_id FROM ${attemptChild} ORDER BY request_id LIMIT 1`)
  if (attempts.length) throw new Error('Request history range retains S3 attempt keys')
}
