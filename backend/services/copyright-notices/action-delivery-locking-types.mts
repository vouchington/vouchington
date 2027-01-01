export type LockedCopyrightActionDelivery = {
  lease_token: string
  copyright_notice_id: string
  copyright_restriction_id: string
  placement_id: string
  image_id: string | null
  media_upload_id?: string | null
  expected_placement_revision: number
  action: 'withhold' | 'restore'
  copyright_notice_deadline_id: string | null
  copyright_notice_submission_id: string | null
  restriction_lifted_at: Date | null
  human_reviewed_at: Date | null
  human_review_action: 'confirm' | 'reverse' | null
  reversal_authorized: boolean
  reversal_by_review: boolean
  reversal_by_appeal: boolean
  reversal_by_administrator_lift: boolean
  reversal_by_complaint: boolean
  filing_release_authorized: boolean
  hold_resolution_authorized: boolean
  earliest_restoration_at: Date | null
  resolved_at: Date | null
  cancelled_at: Date | null
}
