import type { CopyrightEmailIntake } from '@/lib/api/client/copyright-email-intakes'
import {
  createCopyrightEmailApprovalDraft,
  type CopyrightEmailApprovalDraft,
} from './copyright-email-approval-model'
import {
  createCopyrightEmailCorrespondenceDraft,
  type CopyrightEmailCorrespondenceDraft,
} from './copyright-email-correspondence-model'

// We omit selected IDs from the comparison. selectionEdited counts even a selection made and cleared.
function approvalValues(draft: CopyrightEmailApprovalDraft) {
  return JSON.stringify([
    draft.jurisdiction,
    draft.has_good_faith_belief,
    draft.has_accuracy_authority_under_penalty_of_perjury,
    draft.claimant_display_name,
    draft.claimant_contact,
    draft.claimant_email,
    draft.work_description,
    draft.electronic_signature,
    draft.targets.map(target => target.target_url),
  ])
}

export function hasUnsavedEmailReview(
  detail: CopyrightEmailIntake,
  draft: CopyrightEmailApprovalDraft | null,
  correspondenceDraft: CopyrightEmailCorrespondenceDraft,
  typed: string[],
) {
  if (typed.some(Boolean) || draft?.targets.some(target => target.selectionEdited)) return true
  if (
    JSON.stringify(correspondenceDraft) !==
    JSON.stringify(createCopyrightEmailCorrespondenceDraft())
  )
    return true
  const seeded = createCopyrightEmailApprovalDraft(detail.recommendation?.structured_output)
  return draft !== null && approvalValues(draft) !== approvalValues(seeded)
}
