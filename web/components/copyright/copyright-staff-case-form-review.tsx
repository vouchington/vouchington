'use client'

import { useUiLocale } from '@/lib/i18n/ui-locale-context'
import { useTranslations } from '@/lib/i18n/use-translations'
import type { Translator } from '@ts-shared/ui-messages'
import { formatUtcDateTime } from '@ts-shared/utils/format'
import { reviewCopyrightFormIntake } from '@/lib/api/client/copyright-notices'
import type { CopyrightStaffQueueItem } from '@/types/copyright-notices'
import { CopyrightStaffFormGuidance } from './copyright-staff-form-guidance'
import {
  copyrightScreeningRecommendationLabel,
  copyrightScreeningStateLabel,
  copyrightSourceKindLabel,
} from './copyright-staff-labels'
import { ReviewButtons, type SubmitReview } from './copyright-staff-review-buttons'

type FormReview = NonNullable<CopyrightStaffQueueItem['form_review']>

function screeningSummary(
  { screening, source_kind }: FormReview,
  reviewed: boolean,
  t: Translator,
): string {
  if (!screening) {
    return t('copyright.staff.formReview.sourceSummary', {
      source: copyrightSourceKindLabel(source_kind, t),
    })
  }
  if (screening.state === 'completed') {
    const recommendation = copyrightScreeningRecommendationLabel(screening.recommendation, t)
    const rationale = screening.rationale?.trim()
    return rationale
      ? t('copyright.staff.agentRecommendationWithRationale', { recommendation, rationale })
      : t('copyright.staff.agentRecommendation', { recommendation })
  }
  const state = copyrightScreeningStateLabel(screening.state, t)
  return reviewed
    ? t('copyright.staff.formReview.screeningStateReviewed', { state })
    : t('copyright.staff.formReview.screeningStatePendingReview', { state })
}

/**
 * The intake's screening and AI guidance stay visible after a moderator records the review, so a
 * later reviewer sees what the intake reviewer saw. Only an unreviewed intake offers the decision.
 */
export function CopyrightStaffFormReview({
  canSubmit,
  formReview,
  pending,
  rationale,
  submit,
}: {
  canSubmit: boolean
  formReview: FormReview | null
  pending: boolean
  rationale: string
  submit: SubmitReview
}) {
  const t = useTranslations()
  const uiLocale = useUiLocale()
  if (!formReview) return null
  const { review } = formReview
  const guidance = formReview.screening?.guidance
  return (
    <>
      {review ? (
        <section className='space-y-2'>
          <h3 className='font-medium'>Form review recorded</h3>
          <p className='text-sm'>
            {review.is_accepted ? 'Approved' : 'Rejected'} by{' '}
            {review.reviewed_by_id ? 'a moderator' : 'a deleted moderator account'} on{' '}
            <time dateTime={review.reviewed_at}>
              {formatUtcDateTime(review.reviewed_at, uiLocale)}
            </time>
            .
          </p>
          <p className='text-sm'>{screeningSummary(formReview, true, t)}</p>
        </section>
      ) : (
        <ReviewButtons
          pending={pending}
          canSubmit={canSubmit}
          submit={submit}
          approve={() => reviewCopyrightFormIntake(formReview.intake_id, true, rationale)}
          reject={() => reviewCopyrightFormIntake(formReview.intake_id, false, rationale)}
          heading='Pending form review'
          description={screeningSummary(formReview, false, t)}
          approveLabel='Approve intake'
          rejectLabel='Reject intake'
        />
      )}
      {guidance ? <CopyrightStaffFormGuidance guidance={guidance} /> : null}
    </>
  )
}
