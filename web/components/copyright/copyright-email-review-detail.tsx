import { UnsavedChangesGuard } from '@/components/shared/unsaved-changes-guard'
import { hasUnsavedEmailReview } from './copyright-email-review-unsaved'
import { useState, type Dispatch, type SetStateAction } from 'react'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { CopyrightEmailApprovalFields } from './copyright-email-approval-fields'
import {
  isCompleteCopyrightEmailApprovalDraft,
  type CopyrightEmailApprovalDraft,
} from './copyright-email-approval-model'
import type { CopyrightEmailIntake } from '@/lib/api/client/copyright-email-intakes'
import { CopyrightEmailInformationRequestField } from './copyright-email-information-request-field'
import { isValidCopyrightEmailInformationMessage } from './copyright-email-information-request-model'
import { CopyrightEmailReplyAddressField } from './copyright-email-reply-address-field'
import { CopyrightEmailNoticeAssociation } from './copyright-email-notice-association'
import { CopyrightEmailCorrespondenceActions } from './copyright-email-correspondence-actions'
import type { CopyrightEmailCorrespondenceDraft } from './copyright-email-correspondence-model'
import { CopyrightEmailReviewEvidence } from './copyright-email-review-evidence'
import { isSeparateCopyrightEmailCase } from './copyright-email-review-path'

export function CopyrightEmailReviewDetail({
  detail,
  draft,
  loading,
  rationale,
  manualFallbackReason,
  replyEmail,
  correspondenceDraft,
  onChangeDraft,
  onChangeRationale,
  onChangeManualFallbackReason,
  onChangeReplyEmail,
  onChangeCorrespondenceDraft,
  onApproveInitial,
  onRejectInitial,
  onRequestInformation,
  onAdmitCorrespondence,
  onRejectCorrespondence,
  onAssociateWithNotice,
}: {
  detail: CopyrightEmailIntake
  draft: CopyrightEmailApprovalDraft | null
  loading: boolean
  rationale: string
  manualFallbackReason: string
  replyEmail: string
  correspondenceDraft: CopyrightEmailCorrespondenceDraft
  onChangeDraft: Dispatch<SetStateAction<CopyrightEmailApprovalDraft>>
  onChangeRationale: (value: string) => void
  onChangeManualFallbackReason: (value: string) => void
  onChangeReplyEmail: (value: string) => void
  onChangeCorrespondenceDraft: (draft: CopyrightEmailCorrespondenceDraft) => void
  onApproveInitial: () => void
  onRejectInitial: () => void
  onRequestInformation: (message: string) => void
  onAdmitCorrespondence: () => void
  onRejectCorrespondence: () => void
  onAssociateWithNotice: (noticeId: string) => void
}) {
  // Only an information request uses this message, so it lives here: the parent remounts this
  // component for each intake, which clears it, and a failed request keeps what staff typed.
  const [informationMessage, setInformationMessage] = useState('')
  const separateCase = isSeparateCopyrightEmailCase(detail.review_path)
  const requiresFallback = !detail.recommendation && !manualFallbackReason.trim()
  return (
    <section className='space-y-3'>
      <h2 className='text-xl font-semibold'>Staff-private evidence</h2>
      <CopyrightEmailReviewEvidence detail={detail} />
      <fieldset
        className='min-w-0 space-y-3'
        disabled={loading}
      >
        {separateCase && draft && (
          <CopyrightEmailApprovalFields
            disabled={loading}
            draft={draft}
            onChange={onChangeDraft}
          />
        )}
        <Textarea
          aria-label='Review rationale'
          onChange={event => onChangeRationale(event.target.value)}
          placeholder='Review rationale'
          value={rationale}
        />
        {!detail.recommendation && (
          <Textarea
            aria-label='Manual fallback reason'
            onChange={event => onChangeManualFallbackReason(event.target.value)}
            placeholder='Why staff is proceeding without an agent recommendation'
            value={manualFallbackReason}
          />
        )}
        {separateCase && (
          <CopyrightEmailInformationRequestField
            onChange={setInformationMessage}
            value={informationMessage}
          />
        )}
        {separateCase && !detail.parsed_email && (
          <CopyrightEmailReplyAddressField
            onChange={onChangeReplyEmail}
            value={replyEmail}
          />
        )}
      </fieldset>
      <UnsavedChangesGuard
        dirty={hasUnsavedEmailReview(detail, draft, correspondenceDraft, [
          rationale,
          manualFallbackReason,
          replyEmail,
          informationMessage,
        ])}
      />
      <div className='flex flex-wrap gap-2'>
        {separateCase ? (
          <>
            <Button
              data-pw='copyright-email-review-detail-approve-initial'
              disabled={
                loading ||
                !rationale.trim() ||
                !draft ||
                !isCompleteCopyrightEmailApprovalDraft(draft) ||
                requiresFallback
              }
              onClick={onApproveInitial}
            >
              Approve structured intake
            </Button>
            <Button
              data-pw='copyright-email-review-detail-request-information'
              disabled={
                loading ||
                !rationale.trim() ||
                !isValidCopyrightEmailInformationMessage(informationMessage) ||
                requiresFallback
              }
              onClick={() => onRequestInformation(informationMessage)}
              variant='outline'
            >
              Request information
            </Button>
            <Button
              data-pw='copyright-email-review-detail-reject-initial'
              disabled={loading || !rationale.trim() || requiresFallback}
              onClick={onRejectInitial}
              variant='destructive'
            >
              Reject email intake
            </Button>
          </>
        ) : detail.review_path === 'matched_thread' ? (
          <CopyrightEmailCorrespondenceActions
            detail={detail}
            draft={correspondenceDraft}
            loading={loading}
            onAdmit={onAdmitCorrespondence}
            onChange={onChangeCorrespondenceDraft}
            onReject={onRejectCorrespondence}
            rationale={rationale}
            requiresFallback={requiresFallback}
          />
        ) : (
          <p className='text-sm text-muted-foreground'>
            This reply needs to be linked to its existing case before you can review it.
          </p>
        )}
      </div>
      {detail.linked_notice === null && (
        <CopyrightEmailNoticeAssociation
          loading={loading}
          onAssociateWithNotice={onAssociateWithNotice}
        />
      )}
    </section>
  )
}
