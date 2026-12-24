import type { TransactionQuery } from '@data-stores/psql/types'
import sql from 'sql-template-strings'

export async function deleteBlueskyDataForUserBatch(
  userId: string,
  batchSize: number,
  query: TransactionQuery,
): Promise<boolean> {
  const { rows: completions } = await query<{
    account_link_authorization_id: string
  }>(sql`/* deleteBlueskyDataForUserBatch:completions */
    SELECT completion.account_link_authorization_id
    FROM bluesky_link_completions completion
    WHERE completion.user_id = ${userId}
    ORDER BY completion.account_link_authorization_id LIMIT ${batchSize}`)
  if (completions.length > 0) {
    await query(sql`/* deleteBlueskyDataForUserBatch:deleteCompletions */
      DELETE FROM bluesky_link_completions
      WHERE user_id = ${userId}
        AND account_link_authorization_id = ANY(${completions.map(row => row.account_link_authorization_id)}::uuid[])`)
    return true
  }

  const { rows: accounts } = await query<{ link_authorization_id: string }>(
    sql`/* deleteBlueskyDataForUserBatch:accounts */
      SELECT account.link_authorization_id
      FROM bluesky_linked_accounts account
      JOIN bluesky_link_authorizations link_auth
        ON link_auth.id = account.link_authorization_id
      WHERE account.user_id = ${userId} OR link_auth.user_id = ${userId}
      ORDER BY account.link_authorization_id LIMIT ${batchSize}`,
  )
  if (accounts.length > 0) {
    // Not by DID: another member's sign-in may have replaced an expired row since the read above.
    await query(sql`/* deleteBlueskyDataForUserBatch:deleteAccounts */
      DELETE FROM bluesky_linked_accounts
      WHERE link_authorization_id = ANY(${accounts.map(row => row.link_authorization_id)}::uuid[])`)
    return true
  }

  const { rows: authorizations } = await query<{
    id: string
  }>(sql`/* deleteBlueskyDataForUserBatch:authorizations */
    SELECT id FROM bluesky_link_authorizations
    WHERE user_id = ${userId}
      AND status IN ('pending', 'callback_claimed', 'handoff_ready', 'attached')
    ORDER BY id LIMIT ${batchSize}`)
  if (authorizations.length === 0) return false
  await query(sql`/* deleteBlueskyDataForUserBatch:retireAuthorizations */
    UPDATE bluesky_link_authorizations
    SET revoked_at = CASE WHEN attached_at IS NOT NULL THEN clock_timestamp() ELSE revoked_at END,
        rejected_at = CASE WHEN attached_at IS NULL THEN clock_timestamp() ELSE rejected_at END
    WHERE id = ANY(${authorizations.map(row => row.id)}::uuid[])
      AND user_id = ${userId}`)
  return true
}
