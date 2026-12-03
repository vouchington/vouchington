import { getDataRequestLimits } from './work-limits.mts'
import { beginTransaction, write, type QueryOptions } from '@data-stores/psql'
import sql from 'sql-template-strings'
import { lockActiveDataRequestUser } from './active-user-lock.mts'
import { getDataRequestUserId } from './get.mts'

export async function markDataRequestProcessing(
  requestId: string,
  processingAttemptId?: string,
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

export async function markDataRequestReady(
  requestId: string,
  s3Key: string,
  expiresAt: Date,
  processingAttemptId?: string,
): Promise<boolean> {
  const { rowCount } = await write(sql`/* markDataRequestReady */
    UPDATE user_data_requests
    SET completed_at = CURRENT_TIMESTAMP,
        s3_key = ${s3Key},
        expires_at = ${expiresAt}
    WHERE id = ${requestId}
      AND processing_started_at IS NOT NULL
      AND completed_at IS NULL
      AND failed_at IS NULL
      AND (${processingAttemptId ?? null}::uuid IS NULL OR processing_attempt_id = ${processingAttemptId ?? null})
  `)
  return (rowCount ?? 0) > 0
}

export async function markDataRequestFailed(
  requestId: string,
  processingAttemptId?: string,
  errorMessage = 'Account data export failed',
  terminal = true,
): Promise<boolean> {
  const { rowCount } = await write(sql`/* markDataRequestFailed */
    UPDATE user_data_requests
    SET failed_at = CASE WHEN ${terminal} THEN CURRENT_TIMESTAMP ELSE NULL END,
        processing_started_at = NULL,
        last_error_message = ${errorMessage.slice(0, 2000)}
    WHERE id = ${requestId}
      AND completed_at IS NULL
      AND failed_at IS NULL
      AND (${processingAttemptId ?? null}::uuid IS NULL OR processing_attempt_id = ${processingAttemptId ?? null})
  `)
  return (rowCount ?? 0) > 0
}

/**
 * Claims a bounded page and clears its keys so the next scheduled run can advance.
 * lock-reason: prevents: returning an S3 key already claimed by account erasure.
 * Writer: processUserDeletionAccountDataBatch records the key in user_deletion_external_works
 * and clears user_data_requests.s3_key in the same transaction.
 */
export async function expireDataRequests(
  batchSize = getDataRequestLimits().batchSize,
  requestIds?: readonly string[],
  options?: QueryOptions,
): Promise<string[]> {
  const { rows } = await write(
    sql`/* expireDataRequests */
    WITH reclaimable AS (
      -- cross-partition: completed exports can still hold S3 keys in older request partitions
      -- no-mistakes-disable-next-line postgres-required-predicates: expiry is independent of the request ID partition
      SELECT id, s3_key FROM user_data_requests
      WHERE (${requestIds ?? null}::uuid[] IS NULL OR id = ANY(${requestIds ?? null}::uuid[]))
        AND completed_at IS NOT NULL
        AND failed_at IS NULL
        AND s3_key IS NOT NULL
        AND expires_at IS NOT NULL
        AND expires_at < NOW()
      ORDER BY expires_at, id LIMIT ${batchSize} FOR UPDATE SKIP LOCKED
    )
    UPDATE user_data_requests
    SET s3_key = NULL
    FROM reclaimable
    WHERE user_data_requests.id = reclaimable.id
    RETURNING reclaimable.s3_key
  `,
    options,
  )
  return rows.flatMap(row => {
    const key = (row as { s3_key: string | null }).s3_key
    return key ? [key] : []
  })
}
