import type { TransactionQuery } from '@data-stores/psql'
import { lockRetentionPreservationAccounts } from '@data-stores/psql/retention-preservation-lock'
import sql from 'sql-template-strings'

/** Order a refund-attribution page against hold placement before its DELETE takes its snapshot. */
export async function lockRefundAttributionAccounts(
  query: TransactionQuery,
  latestChangeIds: string[],
): Promise<void> {
  await lockRetentionPreservationAccounts(
    query,
    sql`SELECT attribution.user_id FROM membership_refund_attributions attribution
      WHERE attribution.latest_change_id = ANY(${latestChangeIds}::uuid[])`,
  )
}

/**
 * The delete keeps a whole chain when its flagger user or any change actor is held. Lock the page's
 * flagger rows first so an in-flight append finishes (and its actor is read) or waits for this
 * purge, then lock the flagger users and change actors and return the locked ids. The actor read
 * is bounded; the delete defers a chain whose actors exceed the bound, so it is kept, never purged
 * under a hold.
 */
export async function lockTrustedFlaggerChainAccounts(
  query: TransactionQuery,
  changeIds: string[],
): Promise<string[]> {
  await query(
    sql`/* lockTrustedFlaggerRows */
      SELECT flagger.id FROM copyright_trusted_flaggers flagger
      WHERE flagger.id IN (
        SELECT page_row.copyright_trusted_flagger_id FROM copyright_trusted_flagger_changes page_row
        WHERE page_row.id = ANY(${changeIds}::uuid[])
      )
      ORDER BY flagger.id
      -- lock-reason: prevents: purging a chain prefix whose new actor's hold commits after this read of the actors; writer: recordCopyrightTrustedFlaggerChange (flagger row FOR NO KEY UPDATE).
      FOR SHARE`,
  )
  const { rows } = await query<{ account_ids: string[] | null }>(
    sql`/* readTrustedFlaggerChainAccounts */
      WITH page_flagger AS (
        SELECT DISTINCT page_row.copyright_trusted_flagger_id
        FROM copyright_trusted_flagger_changes page_row
        WHERE page_row.id = ANY(${changeIds}::uuid[])
      )
      SELECT array_agg(DISTINCT account.id) AS account_ids FROM (
        SELECT flagger.user_id AS id FROM page_flagger
        JOIN copyright_trusted_flaggers flagger ON flagger.id = page_flagger.copyright_trusted_flagger_id
        UNION
        SELECT chain_actor.changed_by_id FROM page_flagger
        CROSS JOIN LATERAL (
          SELECT DISTINCT chain_row.changed_by_id FROM copyright_trusted_flagger_changes chain_row
          WHERE chain_row.copyright_trusted_flagger_id = page_flagger.copyright_trusted_flagger_id
          LIMIT 1000
        ) chain_actor
      ) account WHERE account.id IS NOT NULL`,
  )
  const accountIds = rows[0]?.account_ids ?? []
  await lockRetentionPreservationAccounts(query, sql`SELECT unnest(${accountIds}::uuid[])`)
  return accountIds
}
