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

/** The delete keeps a whole chain when its flagger user or any change actor is held, so lock them all. */
export async function lockTrustedFlaggerChainAccounts(
  query: TransactionQuery,
  changeIds: string[],
): Promise<void> {
  await lockRetentionPreservationAccounts(
    query,
    sql`SELECT flagger.user_id FROM copyright_trusted_flagger_changes page_row
      JOIN copyright_trusted_flaggers flagger ON flagger.id = page_row.copyright_trusted_flagger_id
      WHERE page_row.id = ANY(${changeIds}::uuid[])
      UNION
      SELECT chain_row.changed_by_id FROM copyright_trusted_flagger_changes page_row
      JOIN copyright_trusted_flagger_changes chain_row
        ON chain_row.copyright_trusted_flagger_id = page_row.copyright_trusted_flagger_id
      WHERE page_row.id = ANY(${changeIds}::uuid[])`,
  )
}
