import { write } from '@data-stores/psql'
import sql from 'sql-template-strings'

export async function markTestMembershipPurchaseIntentFailed(
  purchaseIntentId: string,
): Promise<void> {
  const { rowCount } = await write(sql`/* markTestMembershipPurchaseIntentFailed */
    UPDATE membership_purchase_intents
    SET launched_at = NULL, failed_at = CURRENT_TIMESTAMP, failure_code = 'test_failure'
    WHERE id = ${purchaseIntentId} AND failed_at IS NULL`)
  if (rowCount !== 1) throw new Error('Test membership purchase intent was not marked failed')
}

/** Ends an intent's launch window while its provider checkout stays payable. */
export async function lapseTestMembershipPurchaseIntent(purchaseIntentId: string): Promise<void> {
  const { rowCount } = await write(sql`/* lapseTestMembershipPurchaseIntent */
    UPDATE membership_purchase_intents
    SET expires_at = uuid_extract_timestamp(id) + INTERVAL '1 millisecond'
    WHERE id = ${purchaseIntentId}`)
  if (rowCount !== 1) throw new Error('Test membership purchase intent was not lapsed')
}
