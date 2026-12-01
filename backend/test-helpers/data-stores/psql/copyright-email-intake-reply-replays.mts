import { beginTransaction, read } from '@data-stores/psql'
import sql from 'sql-template-strings'

/** Sets one erasure condition while retaining a delivery eligible by its transport state. */
export async function makeTestCopyrightDeliverySourceUnavailable(
  intakeId: string,
  cause: 'erased receipt' | 'cleared pointer',
): Promise<void> {
  await using transaction = await beginTransaction()
  if (cause === 'erased receipt') {
    await transaction(sql`/* markTestCopyrightDeliveryReceiptErased */
      UPDATE copyright_notice_email_intake_receipts SET erased_at = CURRENT_TIMESTAMP
      WHERE id = ${intakeId}`)
  } else {
    await transaction(sql`/* enableTestCopyrightDeliverySourceErasure */
      SELECT set_config('app.copyright_retention_erasure', 'on', true)`)
    await transaction(sql`/* clearTestCopyrightDeliverySourcePointer */
      UPDATE copyright_notice_email_intakes SET raw_storage_object_id = NULL
      WHERE id = ${intakeId}`)
  }
  await transaction.commit()
}

/** The audit rows that name a delivery intent as the replayed delivery, oldest first. */
export async function readTestCopyrightDeliveryIntentReplayEvents(intentId: string): Promise<
  Array<{
    copyright_notice_id: string | null
    change_type: string
    changed_by_id: string | null
  }>
> {
  const { rows } = await read<{
    copyright_notice_id: string | null
    change_type: string
    changed_by_id: string | null
  }>(sql`/* readTestCopyrightDeliveryIntentReplayEvents */
    SELECT copyright_notice_id, change_type, changed_by_id
    FROM copyright_notice_lifecycle_changes
    WHERE copyright_notice_delivery_work_item_id = ${intentId}
    ORDER BY id
  `)
  return rows
}

/** What a replay resets and what it must leave alone, read straight from the intent row. */
export async function readTestCopyrightDeliveryIntentReplayFacts(intentId: string): Promise<{
  state: string
  attempt_count: number
  failed_at: Date | null
  intake_source_retired_at: Date | null
  body_ciphertext: string | null
  lease_token: string | null
  leased_at: Date | null
  lease_expires_at: Date | null
}> {
  const { rows } = await read<{
    state: string
    attempt_count: number
    failed_at: Date | null
    intake_source_retired_at: Date | null
    body_ciphertext: string | null
    lease_token: string | null
    leased_at: Date | null
    lease_expires_at: Date | null
  }>(sql`/* readTestCopyrightDeliveryIntentReplayFacts */
    SELECT state, attempt_count, failed_at, intake_source_retired_at, body_ciphertext,
      lease_token, leased_at, lease_expires_at
    FROM copyright_notice_delivery_work_items
    WHERE id = ${intentId}
  `)
  return rows[0]!
}
