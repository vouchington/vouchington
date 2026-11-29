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
