/* oxlint-disable no-await-in-loop -- each partition DDL step depends on the prior step on one transaction connection. */
import type { ClassifierResultTable } from '../config-driven/utils/partition-config.mts'
import { assertPartitionMinimum } from '../partition-sizes.mts'
import { beginBoundedTransaction } from '../setup.mts'
import type { QueryExecutor } from '../types.mts'
import { getPartitionDropAgeRefusal } from './partition-drop-guard.mts'
import { assertNoPendingClassifierWork } from './classifier-partition-pending-work.mts'
import {
  parseClassifierPartitionRange,
  type ClassifierPartitionRangeInput,
} from './classifier-partition-range.mts'
import { createClassifierDefaultPartition } from './classifier-default-partitions.mts'
import {
  allRangesAttached,
  assertDefaultsFitRange,
  assertEveryDefaultAttached,
  CLASSIFIER_RESULT_TABLES as TABLES,
  readClassifierChildren,
} from './classifier-partition-catalog.mts'

const CONNECTION_TIMEOUT_MS = 5_000
const STATEMENT_TIMEOUT_MS = 15_000
const TRANSACTION_BUDGET = {
  connectionTimeoutMs: CONNECTION_TIMEOUT_MS,
  statementTimeoutMs: STATEMENT_TIMEOUT_MS,
}
const CANDIDATE_TABLE = 'classifier_decision_batch_candidates'
const CANDIDATE_REFERENCING_TABLES = [
  'topic_classifier_results',
  'story_classifier_results',
] as const

async function hasClassifierRange(
  query: QueryExecutor,
  range: ReturnType<typeof parseClassifierPartitionRange>,
): Promise<boolean> {
  const children = await readClassifierChildren(query, range.nameSuffix)
  assertEveryDefaultAttached(children)
  return allRangesAttached(children, range.nameSuffix, range.fromId, range.toId)
}

function candidateFirst(): ClassifierResultTable[] {
  return [CANDIDATE_TABLE, ...TABLES.filter(table => table !== CANDIDATE_TABLE)]
}

async function detachClassifierChild(
  query: QueryExecutor,
  table: ClassifierResultTable,
  suffix: string,
): Promise<void> {
  const child = `${table}__${suffix}`
  await query(
    suffix === 'default'
      ? `/* createClassifierResultRange:detach */ ALTER TABLE ${table} DETACH PARTITION ${child}`
      : `/* retireClassifierResultRange:detach */ ALTER TABLE ${table} DETACH PARTITION ${child}`,
  )
  // After detach, the result child's independent FK would pin the candidate child.
  if (!CANDIDATE_REFERENCING_TABLES.some(candidateTable => candidateTable === table)) return
  await query(
    `/* releaseDetachedCandidateReferences */ ALTER TABLE ${child} DROP CONSTRAINT fk_${table}__batch_candidate`,
  )
}

/** Reuse the four physical DEFAULT tables as one aligned range; never move immutable rows. */
export async function createClassifierResultRange(
  input: ClassifierPartitionRangeInput,
): Promise<void> {
  const range = parseClassifierPartitionRange(input)
  const nextUtcDay = new Date()
  nextUtcDay.setUTCHours(24, 0, 0, 0)
  if (range.toDate > nextUtcDay) {
    throw new Error('Classifier result ranges cannot be created ahead of observed data')
  }
  {
    await using preflight = await beginBoundedTransaction(TRANSACTION_BUDGET)
    await preflight('/* createClassifierResultRange:readOnly */ SET TRANSACTION READ ONLY')
    await preflight(
      `/* createClassifierResultRange:lockBudget */ SET LOCAL lock_timeout = '2000ms'`,
    )
    if (await hasClassifierRange(preflight, range)) return
    await assertPartitionMinimum(preflight, 'classifier')
    await assertDefaultsFitRange(preflight, range.fromId, range.toId, range.maxDefaultRows)
    await preflight.commit()
  }
  await using transaction = await beginBoundedTransaction(TRANSACTION_BUDGET)
  await guardAndCreateClassifierResultRange(transaction, input, new Date())
  await transaction.commit()
}

/** The caller owns the transaction, so a failed seal rolls back every partition change. */
export async function guardAndCreateClassifierResultRange(
  query: QueryExecutor,
  input: ClassifierPartitionRangeInput,
  referenceDate: Date,
): Promise<void> {
  const range = parseClassifierPartitionRange(input)
  const nextUtcDay = new Date(referenceDate)
  nextUtcDay.setUTCHours(24, 0, 0, 0)
  if (range.toDate > nextUtcDay) {
    throw new Error('Classifier result ranges cannot be created ahead of observed data')
  }
  await query(`/* createClassifierResultRange:lockBudget */ SET LOCAL lock_timeout = '2000ms'`)
  if (await hasClassifierRange(query, range)) return
  await assertPartitionMinimum(query, 'classifier')

  // All DDL and FK validation commit together; failure restores every DEFAULT.
  for (const table of TABLES) {
    // no-mistakes-disable-next-line query-reached-per-item: detaching each of the four DEFAULT children exposes its FK copy. Release the result FKs before detaching the candidate DEFAULT.
    await detachClassifierChild(query, table, 'default')
  }
  // DETACH has drained writers to the original DEFAULTs. Check the stable rows before sealing.
  await assertDefaultsFitRange(query, range.fromId, range.toId, range.maxDefaultRows)
  for (const table of TABLES) {
    // no-mistakes-disable-next-line query-reached-per-item: RENAME targets one relation per statement. Set the four detached children's range names before reattaching them.
    await query(`/* createClassifierResultRange:rename */
      ALTER TABLE ${table}__default RENAME TO ${table}__${range.nameSuffix}`)
  }
  for (const table of candidateFirst()) {
    // no-mistakes-disable-next-line query-reached-per-item: ATTACH targets one parent per statement. Attach the candidate range first so the result FKs can validate.
    await query(`/* createClassifierResultRange:attach */
      ALTER TABLE ${table} ATTACH PARTITION ${table}__${range.nameSuffix}
      FOR VALUES FROM ('${range.fromId}') TO ('${range.toId}')`)
  }
  for (const table of TABLES) {
    // no-mistakes-disable-next-line query-reached-per-item: CREATE TABLE defines one DEFAULT child per statement. Create the replacements after attaching the ranges so ATTACH has no DEFAULT to validate.
    await createClassifierDefaultPartition(query, table)
  }
}

/** Retire exactly four aligned children after the merged partition guard and live-work checks. */
export async function retireClassifierResultRange(
  input: ClassifierPartitionRangeInput,
  minimumRetentionDays: number,
): Promise<void> {
  const range = parseClassifierPartitionRange(input)
  const policy = { minimumRetentionDays }
  const candidate = {
    table: TABLES[0]!,
    partition: `${TABLES[0]}__${range.nameSuffix}`,
    upperBound: range.toDate,
  }
  const preflightRefusal = getPartitionDropAgeRefusal(candidate, policy, new Date())
  if (preflightRefusal) {
    throw new Error(`Classifier result range retirement refused: ${preflightRefusal}`)
  }
  {
    await using preflight = await beginBoundedTransaction(TRANSACTION_BUDGET)
    await preflight('/* retireClassifierResultRange:readOnly */ SET TRANSACTION READ ONLY')
    await preflight(
      `/* retireClassifierResultRange:lockBudget */ SET LOCAL lock_timeout = '2000ms'`,
    )
    if (!(await hasClassifierRange(preflight, range))) return
    await assertNoPendingClassifierWork(preflight, range.fromId, range.toId)
    await preflight.commit()
  }
  await using transaction = await beginBoundedTransaction(TRANSACTION_BUDGET)
  await guardAndRetireClassifierResultRange(transaction, input, minimumRetentionDays, new Date())
  await transaction.commit()
}

/** The caller owns the transaction, including rollback of any partial DDL on refusal. */
export async function guardAndRetireClassifierResultRange(
  query: QueryExecutor,
  input: ClassifierPartitionRangeInput,
  minimumRetentionDays: number,
  referenceDate: Date,
): Promise<void> {
  const range = parseClassifierPartitionRange(input)
  const policy = { minimumRetentionDays }
  const candidate = {
    table: TABLES[0]!,
    partition: `${TABLES[0]}__${range.nameSuffix}`,
    upperBound: range.toDate,
  }
  await query(`/* retireClassifierResultRange:lockBudget */ SET LOCAL lock_timeout = '2000ms'`)
  if (!(await hasClassifierRange(query, range))) return
  const ageRefusal = getPartitionDropAgeRefusal(candidate, policy, referenceDate)
  if (ageRefusal) throw new Error(`Classifier result range retirement refused: ${ageRefusal}`)
  // No CASCADE: an unexpected inbound FK makes the transaction fail and leaves every child attached.
  for (const table of TABLES) {
    // no-mistakes-disable-next-line query-reached-per-item: detach the four children in FK order to drain writes before the live-work check. Each detached result FK must be released before detaching the candidate child.
    await detachClassifierChild(query, table, range.nameSuffix)
  }
  await assertNoPendingClassifierWork(query, range.fromId, range.toId)
  for (const table of TABLES) {
    // no-mistakes-disable-next-line query-reached-per-item: separate restrictive drops of the four children can refuse an unexpected dependency from another child in the drop set.
    await query(`/* retireClassifierResultRange:drop */ DROP TABLE ${table}__${range.nameSuffix}`)
  }
}
