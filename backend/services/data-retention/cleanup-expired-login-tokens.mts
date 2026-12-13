import { getMinUuidv7ForDate } from '@modules/utils'
import type { TransactionQuery } from '@data-stores/psql'

import type { Candidate, Cursor } from './cleanup-auth-session-candidates.mts'
export async function deleteExpiredLoginTokens(
  query: TransactionQuery,
  name: 'email_address_login_tokens' | 'phone_number_login_tokens',
  sweepCutoff: Date,
  batchSize: number,
  cursor: Cursor | undefined,
  lowerBoundDate: Date | undefined,
): Promise<{ page: Candidate[]; deleted: number }> {
  const parameters: unknown[] = [getMinUuidv7ForDate(sweepCutoff)]
  if (lowerBoundDate) parameters.push(getMinUuidv7ForDate(lowerBoundDate))
  if (cursor?.cursor_id) parameters.push(cursor.cursor_id)
  parameters.push(batchSize)
  const { rows } = await query<{ id: string }>(
    name === 'email_address_login_tokens'
      ? lowerBoundDate
        ? cursor?.cursor_id
          ? `/* deleteAuthSessionRetentionTokenPage */
     DELETE FROM email_address_login_tokens
     WHERE id = ANY(ARRAY(
       SELECT id FROM email_address_login_tokens WHERE id < $1::uuid AND id >= $2::uuid AND id > $3::uuid ORDER BY id LIMIT $4
     )) AND id < $1::uuid AND id >= $2::uuid AND id > $3::uuid
     RETURNING id`
          : `/* deleteAuthSessionRetentionTokenPage */
     DELETE FROM email_address_login_tokens
     WHERE id = ANY(ARRAY(
       SELECT id FROM email_address_login_tokens WHERE id < $1::uuid AND id >= $2::uuid ORDER BY id LIMIT $3
     )) AND id < $1::uuid AND id >= $2::uuid
     RETURNING id`
        : cursor?.cursor_id
          ? `/* deleteAuthSessionRetentionTokenPage */
     DELETE FROM email_address_login_tokens
     WHERE id = ANY(ARRAY(
       SELECT id FROM email_address_login_tokens WHERE id < $1::uuid AND id > $2::uuid ORDER BY id LIMIT $3
     )) AND id < $1::uuid AND id > $2::uuid
     RETURNING id`
          : `/* deleteAuthSessionRetentionTokenPage */
     DELETE FROM email_address_login_tokens
     WHERE id = ANY(ARRAY(
       SELECT id FROM email_address_login_tokens WHERE id < $1::uuid ORDER BY id LIMIT $2
     )) AND id < $1::uuid
     RETURNING id`
      : lowerBoundDate
        ? cursor?.cursor_id
          ? `/* deleteAuthSessionRetentionTokenPage */
     DELETE FROM phone_number_login_tokens
     WHERE id = ANY(ARRAY(
       SELECT id FROM phone_number_login_tokens WHERE id < $1::uuid AND id >= $2::uuid AND id > $3::uuid ORDER BY id LIMIT $4
     )) AND id < $1::uuid AND id >= $2::uuid AND id > $3::uuid
     RETURNING id`
          : `/* deleteAuthSessionRetentionTokenPage */
     DELETE FROM phone_number_login_tokens
     WHERE id = ANY(ARRAY(
       SELECT id FROM phone_number_login_tokens WHERE id < $1::uuid AND id >= $2::uuid ORDER BY id LIMIT $3
     )) AND id < $1::uuid AND id >= $2::uuid
     RETURNING id`
        : cursor?.cursor_id
          ? `/* deleteAuthSessionRetentionTokenPage */
     DELETE FROM phone_number_login_tokens
     WHERE id = ANY(ARRAY(
       SELECT id FROM phone_number_login_tokens WHERE id < $1::uuid AND id > $2::uuid ORDER BY id LIMIT $3
     )) AND id < $1::uuid AND id > $2::uuid
     RETURNING id`
          : `/* deleteAuthSessionRetentionTokenPage */
     DELETE FROM phone_number_login_tokens
     WHERE id = ANY(ARRAY(
       SELECT id FROM phone_number_login_tokens WHERE id < $1::uuid ORDER BY id LIMIT $2
     )) AND id < $1::uuid
     RETURNING id`,
    parameters,
  )
  return {
    page: rows
      .map(row => ({ id: row.id, position_at: null }))
      .toSorted((a, b) => a.id.localeCompare(b.id)),
    deleted: rows.length,
  }
}
