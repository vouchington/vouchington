import { assertPartitionMinimum } from '../partition-sizes.mts'
import { beginBoundedTransaction } from '../setup.mts'
import type { QueryExecutor } from '../types.mts'
import {
  parseClassifierPartitionRange,
  type ClassifierPartitionRangeInput,
} from './classifier-partition-range.mts'
import {
  REQUESTS,
  ATTEMPTS,
  TABLES,
  readChildren,
  assertDefaults,
  attachedRangeCount,
} from './operator-user-data-request-catalog.mts'

export type RequestRangeInput = ClassifierPartitionRangeInput
const REQUEST_COLUMNS = `id, user_id, requested_by_id, queued_at, processing_attempt_id,
  dispatched_at, processing_attempts, processing_started_at, completed_at, failed_at,
  last_error_message, s3_key, expires_at, updated_at`
const ATTEMPT_COLUMNS = `request_id, processing_attempt_id, started_at, updated_at,
  upload_lease_expires_at`

type RangeMove = {
  query: QueryExecutor
  range: ReturnType<typeof parseClassifierPartitionRange>
  requestChild: string
  attemptChild: string
}

/** Sample the DEFAULTs and move requests and attempt keys atomically. */
export async function createUserDataRequestRange(input: RequestRangeInput): Promise<void> {
  await using query = await beginBoundedTransaction({
    connectionTimeoutMs: 5_000,
    statementTimeoutMs: 15_000,
  })
  await guardAndCreateUserDataRequestRange(query, input)
  await query.commit()
}

export async function guardAndCreateUserDataRequestRange(
  query: QueryExecutor,
  input: RequestRangeInput,
): Promise<void> {
  const range = parseClassifierPartitionRange(input)
  await query(`/* createUserDataRequestRange:lockBudget */ SET LOCAL lock_timeout = '2000ms'`)
  const children = await readChildren(query, range.nameSuffix)
  assertDefaults(children)
  const attached = attachedRangeCount(children, range.nameSuffix, range.fromId, range.toId)
  if (attached === TABLES.length) return
  if (attached !== 0) throw new Error('Request history range is only partly attached')
  await assertPartitionMinimum(query, 'user-data-request')

  // Refuse an already oversized DEFAULT before starting DDL. The statement timeout
  // bounds ATTACH validation if rows arrive after this sample.
  const { rows: defaultRows } = await query<{ parent_table: string }>(
    `/* createUserDataRequestRange:defaultBudget */
     SELECT 'user_data_requests'::text AS parent_table FROM (
       SELECT id FROM ONLY user_data_requests__default ORDER BY id LIMIT $1
     ) requests
     UNION ALL
     SELECT 'user_data_request_attempts'::text AS parent_table FROM (
       SELECT request_id FROM ONLY user_data_request_attempts__default ORDER BY request_id LIMIT $1
     ) attempts`,
    [range.maxDefaultRows + 1],
  )
  for (const table of TABLES) {
    if (defaultRows.filter(row => row.parent_table === table).length > range.maxDefaultRows)
      throw new Error(`Request history DEFAULT row cap exceeded for ${table}`)
  }

  const requestChild = `${REQUESTS}__${range.nameSuffix}`
  const attemptChild = `${ATTEMPTS}__${range.nameSuffix}`
  const move = { query, range, requestChild, attemptChild }
  await createRangeChildren(move)
  await moveRangeRows(move)
}

async function createRangeChildren({
  query,
  requestChild,
  attemptChild,
}: RangeMove): Promise<void> {
  await query(`/* createUserDataRequestRange:createRequests */
    CREATE TABLE ${requestChild} (LIKE ${REQUESTS} INCLUDING ALL)`)
  await query(`/* createUserDataRequestRange:createAttempts */
    CREATE TABLE ${attemptChild} (LIKE ${ATTEMPTS} INCLUDING ALL)`)
}

async function moveRangeRows(move: RangeMove): Promise<void> {
  const staging = `staged_export_attempts__${move.range.nameSuffix}`
  await stageAndAttachAttempts(move, staging)
  await moveRequests(move.query, move.range, move.requestChild)
  return restoreRangeDependents(move, staging)
}

async function stageAndAttachAttempts(
  { query, range, attemptChild }: RangeMove,
  staging: string,
): Promise<void> {
  await query(`/* createUserDataRequestRange:createAttemptStaging */
    CREATE TEMP TABLE ${staging} (LIKE ${attemptChild}) ON COMMIT DROP`)
  await query(
    `/* createUserDataRequestRange:stageAttempts */
    WITH moved AS (
      DELETE FROM ONLY ${ATTEMPTS}__default
      WHERE (request_id, processing_attempt_id) IN (
        SELECT request_id, processing_attempt_id FROM ONLY ${ATTEMPTS}__default
        WHERE request_id >= $1::uuid AND request_id < $2::uuid
        ORDER BY request_id, processing_attempt_id LIMIT $3
      )
      RETURNING ${ATTEMPT_COLUMNS}
    )
    INSERT INTO pg_temp.${staging} (${ATTEMPT_COLUMNS})
    SELECT ${ATTEMPT_COLUMNS} FROM moved`,
    [range.fromId, range.toId, range.maxDefaultRows],
  )
  // ATTACH validates the DEFAULT before deleting any requests, so a racing attempt either
  // goes into the move or makes ATTACH fail. Once attached, the new child is held by the DDL.
  await query(`/* createUserDataRequestRange:attachAttempts */
    ALTER TABLE ${ATTEMPTS} ATTACH PARTITION ${attemptChild}
    FOR VALUES FROM ('${range.fromId}') TO ('${range.toId}')`)
}

async function moveRequests(
  query: QueryExecutor,
  range: RangeMove['range'],
  requestChild: string,
): Promise<void> {
  await query(
    `/* createUserDataRequestRange:moveRequests */
    WITH moved AS (
      DELETE FROM ONLY ${REQUESTS}__default
      WHERE id IN (
        SELECT id FROM ONLY ${REQUESTS}__default
        WHERE id >= $1::uuid AND id < $2::uuid ORDER BY id LIMIT $3
      )
      RETURNING ${REQUEST_COLUMNS}
    )
    INSERT INTO ${requestChild} (${REQUEST_COLUMNS})
    SELECT ${REQUEST_COLUMNS} FROM moved`,
    [range.fromId, range.toId, range.maxDefaultRows],
  )
  await query(`/* createUserDataRequestRange:attachRequests */
    ALTER TABLE ${REQUESTS} ATTACH PARTITION ${requestChild}
    FOR VALUES FROM ('${range.fromId}') TO ('${range.toId}')`)
}

async function restoreRangeDependents(
  { query, requestChild, attemptChild }: RangeMove,
  staging: string,
): Promise<void> {
  await query(`/* createUserDataRequestRange:restoreAttempts */
    INSERT INTO ${attemptChild} (${ATTEMPT_COLUMNS})
    SELECT ${ATTEMPT_COLUMNS} FROM pg_temp.${staging}`)
  // Deleting source request rows cascaded their active claims. Reestablish the exact claims
  // after attaching the moved rows, which do not fire INSERT triggers retroactively.
  await query(`/* createUserDataRequestRange:restoreActiveClaims */
    INSERT INTO active_user_data_request_claims (user_id, requested_by_id, request_id)
    SELECT user_id, requested_by_id, id FROM ${requestChild}
    WHERE completed_at IS NULL AND failed_at IS NULL
      AND user_id IS NOT NULL AND requested_by_id IS NOT NULL`)
}
