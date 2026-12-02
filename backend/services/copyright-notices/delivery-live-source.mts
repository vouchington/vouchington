import { write } from '@data-stores/psql'
import type { TransactionQuery } from '@data-stores/psql/types'
import sql from 'sql-template-strings'

const caseOwnedDelivery =
  'copyright_notice_delivery_work_items.copyright_notice_email_intake_receipt_id IS NULL'
const matchingLiveSource = `FROM copyright_notice_email_intakes intake
    JOIN copyright_notice_email_intake_receipts receipt ON receipt.id = intake.id
    WHERE intake.id = copyright_notice_delivery_work_items.source_live_intake_id
      AND intake.raw_storage_object_id IS NOT NULL
      AND receipt.erased_at IS NULL`

// The scalar probe keeps recovery on receipt keys. At 50,000 receipts, EXISTS hashed both source tables.
export const COPYRIGHT_DELIVERY_HAS_LIVE_SOURCE = `(
  ${caseOwnedDelivery}
  OR (
    SELECT true
    ${matchingLiveSource}
  ) IS TRUE
)`

export const COPYRIGHT_DELIVERY_CLAIM_HAS_LIVE_SOURCE = `(
  ${caseOwnedDelivery}
  OR EXISTS (
    SELECT 1
    ${matchingLiveSource}
  )
)`

/** Checks the primary at the provider boundary after preparation may have outlived the intake. */
export async function canDispatchCopyrightIntakeEmail(
  intentId: string,
  leaseToken: string,
): Promise<boolean> {
  const { rows } = await write(
    `/* canDispatchCopyrightIntakeEmail */
    SELECT 1 FROM copyright_notice_delivery_work_items
    WHERE id = $1 AND lease_token = $2 AND state = 'claimed'
      AND lease_expires_at > clock_timestamp()
      AND ${COPYRIGHT_DELIVERY_HAS_LIVE_SOURCE}`,
    [intentId, leaseToken],
  )
  return rows.length === 1
}

/** Includes failed replies so a replay using a pre-erasure snapshot cannot reopen one. */
export async function retireCopyrightIntakeDeliveries(
  query: TransactionQuery,
  intakeId: string,
): Promise<void> {
  await query(sql`/* retireCopyrightIntakeDeliveries */
    UPDATE copyright_notice_delivery_work_items
    SET source_live_intake_id = NULL,
      intake_source_retired_at = CASE WHEN sent_at IS NULL THEN COALESCE(intake_source_retired_at, CURRENT_TIMESTAMP)
        ELSE intake_source_retired_at END
    WHERE copyright_notice_email_intake_receipt_id = ${intakeId}
      AND delivery_kind IN ('email_intake_rejected', 'email_intake_needs_information', 'email_intake_received')
      AND source_live_intake_id IS NOT NULL`)
}
