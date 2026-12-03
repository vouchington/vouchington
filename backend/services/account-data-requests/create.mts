import { runWithTransaction, type TransactionQuery } from '@data-stores/psql'
import sql from 'sql-template-strings'
import { attachDerivedStatus } from './derive-status.mts'
import type { UserDataRequest, UserDataRequestRow } from './types.mts'

/** `requestedById` is the caller: the subject, or an administrator exporting on their behalf. */
export async function createDataRequest(
  userId: string,
  requestedById: string,
  { query }: { query?: TransactionQuery } = {},
): Promise<UserDataRequest> {
  // lock-reason: prevents: export admission after the account deletion fence; writer: account deletion.
  const statement = sql`/* createDataRequest */
      WITH active_user_lock AS MATERIALIZED (
        SELECT fn_lock_active_user_for_mutation(${userId})
      )
      INSERT INTO user_data_requests (user_id, requested_by_id)
      SELECT ${userId}, ${requestedById}
      FROM active_user_lock
      RETURNING
        id,
        user_id,
        requested_by_id,
        queued_at,
        processing_attempt_id,
        dispatched_at,
        processing_attempts,
        processing_started_at,
        completed_at,
        failed_at,
        last_error_message,
        s3_key,
        expires_at,
        uuid_extract_timestamp(id) AS created_at,
        updated_at
    `
  const { rows } = await runWithTransaction(query, transaction => transaction(statement))
  return attachDerivedStatus(rows[0] as UserDataRequestRow)
}
