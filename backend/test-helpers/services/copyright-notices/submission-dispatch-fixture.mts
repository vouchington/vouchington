import {
  COPYRIGHT_COUNTER_NOTICE_GUIDANCE_ELEMENTS,
  COPYRIGHT_LEGAL_HOLD_GUIDANCE_CRITERIA,
} from '@ts-shared/utils/copyright-submission-guidance'
import { insertUnreviewedCopyrightSubmission } from '../../data-stores/psql/copyright-unreviewed-submission.mts'
import { copyrightAppealRecommendations } from '../../../services/copyright-notices/appeal-recommendations.mts'
import { appendCopyrightSubmissionGuidance } from '../../../services/copyright-notices/submission-guidance.mts'
import { createSignedInCopyrightForm } from './screened-form.mts'

export async function createTestCopyrightSubmissionDispatches(
  stage: 'appeal' | 'submission-guidance',
) {
  const { intake } = await createSignedInCopyrightForm()
  const receivedAt = new Date()
  const submissions = await Promise.all(
    Array.from({ length: 6 }, (_, index) => {
      const kind =
        stage === 'appeal' ? 'appeal' : index % 2 === 0 ? 'counter_notice' : 'court_or_ccb_hold'
      return insertUnreviewedCopyrightSubmission({
        noticeId: intake.copyright_notice_id,
        kind,
        receivedAt,
      }).then(id => ({ id, kind }))
    }),
  )
  const ordered = submissions.toSorted((a, b) => a.id.localeCompare(b.id))
  await Promise.all(
    [ordered[0]!, ordered[1]!, ordered[3]!].map(async submission => {
      const metadata = {
        submissionId: submission.id,
        inputSha256: Buffer.alloc(32),
        promptVersion: 'dispatch-fixture-v1',
        model: 'dispatch-fixture',
      }
      const saved =
        submission.kind === 'appeal'
          ? await copyrightAppealRecommendations.append({
              ...metadata,
              recommendation: 'uncertain',
              rationale: 'Synthetic recommendation.',
            })
          : await appendCopyrightSubmissionGuidance({
              ...metadata,
              guidance: {
                summary: 'Synthetic guidance.',
                ...(submission.kind === 'counter_notice'
                  ? {
                      elements: COPYRIGHT_COUNTER_NOTICE_GUIDANCE_ELEMENTS.map(element => ({
                        element,
                        status: 'present' as const,
                        gap: null,
                      })),
                    }
                  : {
                      criteria: COPYRIGHT_LEGAL_HOLD_GUIDANCE_CRITERIA.map(criterion => ({
                        criterion,
                        status: 'present' as const,
                        gap: null,
                      })),
                    }),
                risk_notes: [],
              },
            })
      if (!saved) throw new Error('Could not complete dispatch fixture')
    }),
  )
  return ordered.map(submission => submission.id)
}
