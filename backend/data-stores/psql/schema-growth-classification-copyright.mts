// Durable copyright receipt and case projections have no fixed cardinality cap.
export const COPYRIGHT_RETENTION_UNBOUNDED_TABLES = [
  [
    'copyright_notice_email_intakes',
    'Retained SES replay identities survive private intake erasure and grow with inbound email; indexed message-id reads remain selective.',
  ],
  [
    'copyright_email_receipt_preservation_holds',
    'At most one open hold belongs to each retained receipt and its rows are deleted when that receipt review retires; the receipt index bounds reads.',
  ],
  [
    'copyright_notice_guest_capability_identities',
    'Retained guest capability identities survive live-token pruning and grow with issuance; case and identity indexes keep reads selective.',
  ],
  [
    'copyright_notice_email_intake_recommendation_identities',
    'Minimal recommendation identities preserve published ids and review provenance after operational output expires; receipt and digest indexes bound lookup.',
  ],
  [
    'copyright_repeat_infringer_account_states',
    'At most one current repeat-infringer result and open-review pointer belongs to each retained account identity.',
  ],
] as const
