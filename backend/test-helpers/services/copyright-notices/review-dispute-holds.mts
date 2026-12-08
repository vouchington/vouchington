import type { CopyrightHoldProceedingKind } from '../../../services/copyright-notices/types.mts'
import { appendCopyrightLegalHoldAssessment } from '../../../services/copyright-notices/holds.mts'
import { resolveCopyrightLegalHold } from '../../../services/copyright-notices/hold-resolution.mts'
import { resolveCopyrightImagePlacement } from '../../../services/copyright-notices/placement-resolution.mts'
import {
  placeCopyrightCasePreservationHold,
  releaseCopyrightCasePreservationHold,
} from '../../../services/copyright-notices/retention-review-closures.mts'
import { readCopyrightNoticeTargetId } from '../../data-stores/psql/copyright-notice-reads.mts'
import { insertUnreviewedCopyrightSubmission } from '../../data-stores/psql/copyright-unreviewed-submission.mts'
import { insertTestImage, insertTestPostImage } from '../../entities/images.mts'
import { createTestUser } from '../../entities/users.mts'
import { createCopyrightNoticeAggregate } from './create-notice-aggregate.mts'

export async function createReviewDisputeCopyrightHoldFixture(postId: string, authorId: string) {
  const [imageId, moderator] = await Promise.all([
    insertTestImage(authorId),
    createTestUser({ extraRoles: ['moderator'] }),
  ])
  await insertTestPostImage({ postId, imageId })
  const target = await resolveCopyrightImagePlacement({
    surfaceKind: 'post-image',
    postId,
    imageId,
    hostedUseUrl: 'https://voucha.ai/review-dispute-retention-fixture',
  })
  const notice = await createCopyrightNoticeAggregate({
    jurisdiction: 'us_dmca',
    receivedAt: new Date(),
    claimantUserId: null,
    claimantDisplayName: 'Test claimant',
    claimantContactCiphertext: 'synthetic contact',
    workDescription: 'Synthetic work on the disputed review',
    policyVersion: 'test-v1',
    initialSubmission: { kind: 'notice', sourceKind: 'email', bodyCiphertext: 'synthetic body' },
    targets: [target],
  })
  return {
    async assessProceeding(proceedingKind: CopyrightHoldProceedingKind) {
      const receivedAt = new Date()
      const [submissionId, targetId] = await Promise.all([
        insertUnreviewedCopyrightSubmission({
          noticeId: notice.id,
          kind: 'court_or_ccb_hold',
          receivedAt,
        }),
        readCopyrightNoticeTargetId(notice.id),
      ])
      const assessment = await appendCopyrightLegalHoldAssessment({
        currentUser: moderator,
        submissionId,
        assessedAt: receivedAt,
        fromOriginalClaimant: true,
        proceedingKind,
        ccbClaimKind: proceedingKind === 'ccb' ? 'claim' : null,
        commencedAt: receivedAt,
        receivedByDesignatedAgentAt: receivedAt,
        sameMaterial: true,
        targetIds: [targetId],
        rationale: 'Proceeding concerns the work hosted on the disputed review.',
      })
      return () =>
        resolveCopyrightLegalHold({
          currentUser: moderator,
          assessmentId: assessment.id,
          resolvedAt: new Date(),
          resolutionKind: 'proceeding_ended',
          rationale: 'The proceeding ended.',
        })
    },
    async placeCasePreservationHold() {
      const hold = await placeCopyrightCasePreservationHold(moderator, notice.id, 'court_request')
      return () => releaseCopyrightCasePreservationHold(moderator, notice.id, hold.id)
    },
  }
}
