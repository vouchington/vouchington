import { runCleanupPage } from '@data-stores/psql/cleanup-page'
import { getDataRequestLimits } from './work-limits.mts'
import { beginTransaction, write, type TransactionQuery } from '@data-stores/psql'
import sql from 'sql-template-strings'
import { lockActiveDataRequestUser } from './active-user-lock.mts'
import { retryPostgresDeadlock } from '@data-stores/psql/retry-deadlock'

export const DATA_REQUEST_UPLOAD_LEASE_MS = 600_000

export function markDataRequestProcessing(
  requestId: string,
  processingAttemptId?: string,
): Promise<boolean> {
  return retryPostgresDeadlock(() => claimDataRequestProcessingOnce(requestId, processingAttemptId))
}

async function claimDataRequestProcessingOnce(
  requestId: string,
  processingAttemptId: string | undefined,
): Promise<boolean> {
  await using transaction = await beginTransaction()
  const userId = await getDataRequestUserId(transaction, requestId)
  if (!userId) return false
  const claimed = await claimDataRequestProcessing(
    transaction,
    userId,
    requestId,
    processingAttemptId,
  )
  if (!claimed) return false
  await transaction.commit()
  return true
}

export function leaseDataRequestUpload(
  requestId: string,
  processingAttemptId: string,
  leaseMs = DATA_REQUEST_UPLOAD_LEASE_MS,
): Promise<Date | null> {
  return retryPostgresDeadlock(() =>
    leaseDataRequestUploadOnce(requestId, processingAttemptId, leaseMs),
  )
}

async function leaseDataRequestUploadOnce(
  requestId: string,
  processingAttemptId: string,
  leaseMs: number,
): Promise<Date | null> {
  await using transaction = await beginTransaction()
  const userId = await getDataRequestUserId(transaction, requestId)
  if (!userId || !(await lockActiveDataRequestUser(transaction, userId))) return null
  const { rows } = await transaction<{
    upload_lease_expires_at: Date
  }>(sql`/* leaseDataRequestUpload */
    UPDATE user_data_request_attempts attempt
    SET upload_lease_expires_at = CURRENT_TIMESTAMP
      + (${leaseMs}::int * INTERVAL '1 millisecond')
    FROM user_data_requests request
    WHERE attempt.request_id = request.id
      AND request.id = ${requestId}
      AND request.processing_attempt_id = ${processingAttemptId}
      AND request.processing_started_at IS NOT NULL
      AND request.completed_at IS NULL
      AND request.failed_at IS NULL
      AND attempt.processing_attempt_id = request.processing_attempt_id
    RETURNING attempt.upload_lease_expires_at
  `)
  const leaseExpiresAt = rows[0]?.upload_lease_expires_at ?? null
  if (!leaseExpiresAt) return null
  await transaction.commit()
  return leaseExpiresAt
}

export async function finishDataRequestUpload(
  requestId: string,
  processingAttemptId: string,
): Promise<void> {
  const statement = sql`/* finishDataRequestUpload */
    UPDATE user_data_request_attempts
    SET upload_lease_expires_at = NULL
    WHERE request_id = ${requestId}
      AND processing_attempt_id = ${processingAttemptId}
  `
  await retryPostgresDeadlock(async () => {
    const first = await write(statement)
    if (!first.rowCount) await write(statement)
  })
}

async function getDataRequestUserId(
  query: Parameters<typeof lockActiveDataRequestUser>[0],
  requestId: string,
): Promise<string | null> {
  const statement = sql`/* markDataRequestProcessing:user */
    SELECT user_id FROM user_data_requests WHERE id = ${requestId}
  `
  const first = await query<{ user_id: string | null }>(statement)
  // A lookup waiting for an attach can route to the new child with its pre-attach snapshot.
  const { rows } = first.rows.length ? first : await query<{ user_id: string | null }>(statement)
  return rows[0]?.user_id ?? null
}

async function claimDataRequestProcessing(
  query: Parameters<typeof lockActiveDataRequestUser>[0],
  userId: string,
  requestId: string,
  processingAttemptId: string | undefined,
): Promise<boolean> {
  if (!(await lockActiveDataRequestUser(query, userId))) return false
  await query(sql`/* markDataRequestProcessing:recordAttempt */
    INSERT INTO user_data_request_attempts (
      request_id, processing_attempt_id, upload_lease_expires_at
    )
    SELECT id, processing_attempt_id, NULL
    FROM user_data_requests
    WHERE id = ${requestId}
      AND user_id = ${userId}
      AND processing_started_at IS NULL
      AND completed_at IS NULL
      AND failed_at IS NULL
      AND (${processingAttemptId ?? null}::uuid IS NULL OR processing_attempt_id = ${processingAttemptId ?? null})
    ON CONFLICT (request_id, processing_attempt_id) DO NOTHING
  `)
  const { rowCount } = await query(sql`/* markDataRequestProcessing */
      UPDATE user_data_requests
      SET processing_started_at = CURRENT_TIMESTAMP,
          processing_attempts = processing_attempts + 1,
          last_error_message = NULL,
          s3_key = NULL,
          expires_at = NULL
      WHERE id = ${requestId}
        AND user_id = ${userId}
        AND processing_started_at IS NULL
        AND completed_at IS NULL
        AND failed_at IS NULL
        AND (${processingAttemptId ?? null}::uuid IS NULL OR processing_attempt_id = ${processingAttemptId ?? null})
    `)
  if ((rowCount ?? 0) === 0) return false
  return true
}

/**
 * Claims a bounded page and clears its keys so the next scheduled run can advance.
 * Recheck the key on the write so account erasure and expiry cannot both claim it.
 */
export async function expireDataRequests(
  batchSize = getDataRequestLimits().batchSize,
  requestIds?: readonly string[],
  options?: { query?: TransactionQuery },
): Promise<string[]> {
  const statement = sql`/* expireDataRequests */
    WITH reclaimable AS (
      -- cross-partition: completed exports can still hold S3 keys in older request partitions
      SELECT id, s3_key FROM user_data_requests
      WHERE (${requestIds ?? null}::uuid[] IS NULL OR id = ANY(${requestIds ?? null}::uuid[]))
        AND completed_at IS NOT NULL
        AND failed_at IS NULL
        AND s3_key IS NOT NULL
        AND expires_at IS NOT NULL
        AND expires_at < NOW()
      ORDER BY expires_at, id LIMIT ${batchSize}
    )
    UPDATE user_data_requests
    SET s3_key = NULL
    FROM reclaimable
    WHERE user_data_requests.id = reclaimable.id
      AND user_data_requests.s3_key IS NOT DISTINCT FROM reclaimable.s3_key
      AND user_data_requests.completed_at IS NOT NULL
      AND user_data_requests.failed_at IS NULL
      AND user_data_requests.expires_at < NOW()
    RETURNING reclaimable.s3_key
  `
  const result = await runCleanupPage(query => write(statement, { query }), options?.query)
  if (!result) return []
  return result.rows.flatMap(row => {
    const key = (row as { s3_key: string | null }).s3_key
    return key ? [key] : []
  })
}
