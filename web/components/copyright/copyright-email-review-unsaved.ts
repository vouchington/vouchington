import type { CopyrightEmailIntake } from '@/lib/api/client/copyright-email-intakes'
import {
  createCopyrightEmailApprovalDraft,
  type CopyrightEmailApprovalDraft,
} from './copyright-email-approval-model'
import {
  createCopyrightEmailCorrespondenceDraft,
  type CopyrightEmailCorrespondenceDraft,
} from './copyright-email-correspondence-model'

// Only what staff type. Resolving a target adds ids to the draft without any typing.
function approvalText(draft: CopyrightEmailApprovalDraft) {
  return JSON.stringify([
    draft.claimant_display_name,
    draft.claimant_contact,
    draft.claimant_email,
    draft.work_description,
    draft.electronic_signature,
    draft.targets.map(target => target.target_url),
  ])
}

function correspondenceText(draft: CopyrightEmailCorrespondenceDraft) {
  return JSON.stringify([
    draft.submission_summary,
    draft.appeal_reason,
    draft.name,
    draft.address,
    draft.telephone,
    draft.electronic_signature,
  ])
}

export function hasUnsavedEmailReview(
  detail: CopyrightEmailIntake,
  draft: CopyrightEmailApprovalDraft | null,
  correspondenceDraft: CopyrightEmailCorrespondenceDraft,
  typed: string[],
) {
  if (typed.some(Boolean)) return true
  if (
    correspondenceText(correspondenceDraft) !==
    correspondenceText(createCopyrightEmailCorrespondenceDraft())
  )
    return true
  const seeded = createCopyrightEmailApprovalDraft(detail.recommendation?.structured_output)
  return draft !== null && approvalText(draft) !== approvalText(seeded)
}
