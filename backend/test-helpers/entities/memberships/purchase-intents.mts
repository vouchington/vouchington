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

/** Leave one slot on a single intent without issuing a thousand HTTP requests. */
export async function fillTestResumeKeys(id: string, earlier: string): Promise<void> {
  await write(sql`/* fillTestResumeKeys */
    UPDATE membership_purchase_intents
    SET resume_keys = array_prepend(${earlier}::uuid::text, ARRAY(SELECT uuidv7()::text FROM generate_series(1, 1022)))
    WHERE id = ${id}`)
}

export async function countTestResumeKey(id: string, key: string): Promise<number> {
  const { rows } = await write<{ count: number }>(sql`/* countTestResumeKey */
    SELECT cardinality(array_positions(resume_keys, ${key}::uuid::text)) AS count
    FROM membership_purchase_intents WHERE id = ${id}`)
  return rows[0]!.count
}
