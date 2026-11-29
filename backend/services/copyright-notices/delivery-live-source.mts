import { write } from '@data-stores/psql'
import type { TransactionQuery } from '@data-stores/psql/types'
import sql from 'sql-template-strings'

// The scalar probe follows one receipt key. Case-owned deliveries do not depend on an intake.
export const COPYRIGHT_DELIVERY_HAS_LIVE_SOURCE = `(
  copyright_notice_delivery_work_items.copyright_notice_email_intake_receipt_id IS NULL
  OR (
    SELECT true
    FROM copyright_notice_email_intakes intake
    JOIN copyright_notice_email_intake_receipts receipt ON receipt.id = intake.id
    WHERE intake.id = copyright_notice_delivery_work_items.copyright_notice_email_intake_receipt_id
      AND intake.raw_storage_object_id IS NOT NULL
      AND receipt.erased_at IS NULL
  ) IS TRUE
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
    SET intake_source_retired_at = CURRENT_TIMESTAMP
    WHERE copyright_notice_email_intake_receipt_id = ${intakeId}
      AND delivery_kind IN ('email_intake_rejected', 'email_intake_needs_information', 'email_intake_received')
      AND state IN ('pending', 'claimed', 'failed')
      AND intake_source_retired_at IS NULL`)
}
