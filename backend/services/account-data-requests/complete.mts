import { write } from '@data-stores/psql'
import sql from 'sql-template-strings'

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
