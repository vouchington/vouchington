export const historyTablesWithoutRetentionComments = [
  // These three ledgers still need owner-approved windows.
  // https://github.com/vouchington/vouchington/issues/6865
  'membership_changes',
  'moderation_appeal_lifecycle_changes',
  'review_dispute_lifecycle_changes',
  // This table has no verified cleanup path; its window and owner need an owner decision.
  // https://github.com/vouchington/vouchington/issues/6904
  'mcp_call_audit_events',
]
