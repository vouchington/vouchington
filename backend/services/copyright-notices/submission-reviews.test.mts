import { appendTestCopyrightFormScreening } from '@voucha/test-helpers/copyright-form-screenings'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { copyrightSweepConfig } from './work-limits.mts'
import { describe, expect, it } from 'vitest'
import {
  createTestUser,
  insertTestImage,
  insertTestPost,
  insertTestPostImage,
  removeTestPostImage,
} from '@voucha/test-helpers'
import { readCopyrightNoticeTargetIds } from '@voucha/test-helpers/data-stores/psql/copyright-notice-reads'
import {
  copyrightAppealRecommendations,
  createCopyrightAppeal,
  createCopyrightCounterNotice,
  createCopyrightFormIntake,
  getCopyrightParticipantNoticeDetail,
  prepareCopyrightEmailDelivery,
  reviewCopyrightAppeal,
  reviewCopyrightCounterNotice,
} from './index.mts'
import { applyNonSpamSignedInCopyrightFormScreening } from './form-screenings.mts'
import { getCopyrightSubmissionGuidanceSource } from './submission-guidance.mts'
import { useAutomaticProvisionalWithholding } from '@voucha/test-helpers/services/copyright-notices/automatic-withholding'
import { testCopyrightFormGuidance } from '@voucha/test-helpers/services/copyright-notices/form-guidance'
import { getCopyrightNoticePrivateAggregate } from '@voucha/test-helpers/services/copyright-notices/private-aggregate'

async function createRestrictedFixture(targetCount = 1, detachBeforeScreening = false) {
  const [poster, claimant, moderatorRecord] = await Promise.all([
    createTestUser(),
    createTestUser(),
    createTestUser(),
  ])
  const moderator = { ...moderatorRecord, roles: ['moderator'] } as typeof moderatorRecord
  const slug = `copyright-review-${crypto.randomUUID()}`
  const postId = await insertTestPost({
    title: `copyright review ${crypto.randomUUID()}`,
    slug,
    createdById: poster.id,
    markdown: 'image',
  })
  const images = Array.from({ length: targetCount }, () => insertTestImage(poster.id))
  const imageIds = await Promise.all(images)
  await Promise.all(imageIds.map(imageId => insertTestPostImage({ postId, imageId })))
  const intake = await createCopyrightFormIntake({
    currentUser: claimant,
    requesterIdentity: `user:${claimant.id}`,
    idempotencyKey: crypto.randomUUID(),
    request: {
      jurisdiction: 'us_dmca',
      claimantDisplayName: 'Claimant',
      claimantContact: 'claimant@example.test',
      claimantEmail: 'claimant@example.test',
      workDescription: 'Claimed photograph',
      goodFaithBelief: true,
      accuracyAuthorityUnderPenaltyOfPerjury: true,
      electronicSignature: 'Claimant',
      claimantTargets: imageIds.map(imageId => ({
        surfaceKind: 'post-image' as const,
        postId,
        imageId,
        hostedUseUrl: `https://voucha.ai/posts/${postId}`,
      })),
    },
  })
  await appendTestCopyrightFormScreening({
    intakeId: intake.intake.id,
    inputSha256: Buffer.alloc(32, 4),
    recommendation: 'not_obviously_invalid',
    rationale: 'No obvious spam or invalidity.',
    guidance: testCopyrightFormGuidance,
    promptVersion: 'copyright-form-screening-v2',
    model: 'test-model',
  })
  if (detachBeforeScreening) {
    for (const imageId of imageIds) await removeTestPostImage(postId, imageId)
  }
  await applyNonSpamSignedInCopyrightFormScreening(intake.intake.copyright_notice_submission_id)
  const aggregate = await getCopyrightNoticePrivateAggregate(intake.intake.copyright_notice_id)
  if (!aggregate?.restrictions[0]) throw new Error('fixture restriction missing')
  const targetIds = await readCopyrightNoticeTargetIds(intake.intake.copyright_notice_id)
  return {
    poster,
    slug,
    moderator,
    noticeId: intake.intake.copyright_notice_id,
    targetId: targetIds[0]!,
    targetIds,
    restrictionId: aggregate.restrictions[0].id,
    restrictionIds: aggregate.restrictions.map(restriction => restriction.id),
  }
}

describe('copyright submission moderator reviews', () => {
  useAutomaticProvisionalWithholding()

  it('keeps the immutable placement owner authorized and notified after the image is detached', async () => {
    const fixture = await createRestrictedFixture(1, true)
    const participant = await getCopyrightParticipantNoticeDetail(fixture.noticeId, fixture.poster)
    const aggregate = await getCopyrightNoticePrivateAggregate(fixture.noticeId)
    expect(participant).toMatchObject({
      viewer_role: 'poster',
      respondable_target_ids: [fixture.targetId],
    })
    expect(aggregate?.deliveryIntents).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          recipient_user_id: fixture.poster.id,
          recipient_role: 'poster',
          delivery_kind: 'poster_restriction_notice',
        }),
      ]),
    )
  })

  it('loads a signed-in appeal from its submission-bound encrypted payload', async () => {
    const fixture = await createRestrictedFixture()
    const appeal = await createCopyrightAppeal(
      fixture.poster,
      fixture.noticeId,
      crypto.randomUUID(),
      { reason: 'I created this image.', targetIds: [fixture.targetId] },
    )

    await expect(copyrightAppealRecommendations.get(appeal.submission.id)).resolves.toMatchObject({
      appeal: { reason: 'I created this image.', targetIds: [fixture.targetId] },
      notice: { workDescription: 'Claimed photograph', restrictedTargetCount: 1 },
    })
  })

  it('records advisory provenance and reverses an appealed restriction only by moderator action', async () => {
    const fixture = await createRestrictedFixture()
    const appeal = await createCopyrightAppeal(
      fixture.poster,
      fixture.noticeId,
      crypto.randomUUID(),
      { reason: 'I created this image.', targetIds: [fixture.targetId] },
    )
    await copyrightAppealRecommendations.append({
      submissionId: appeal.submission.id,
      inputSha256: Buffer.alloc(32, 8),
      promptVersion: 'copyright-appeal-v1',
      model: 'test-model',
      recommendation: 'reverse',
      rationale: 'The appeal warrants human review.',
    })
    const aggregate = await getCopyrightNoticePrivateAggregate(fixture.noticeId)
    const recommendation = aggregate?.appealRecommendations[0]
    if (!recommendation) throw new Error('fixture recommendation missing')

    const decision = {
      submissionId: appeal.submission.id,
      currentUser: fixture.moderator,
      recommendationId: recommendation.id,
      manualFallbackReason: null,
      rationale: 'The supplied record supports reversal.',
      decisions: [{ restrictionId: fixture.restrictionId, action: 'reverse' as const }],
    }
    const [result, replay] = await Promise.all([
      reviewCopyrightAppeal(decision),
      reviewCopyrightAppeal(decision),
    ])
    expect(replay).toEqual(result)
    const reviewed = await getCopyrightNoticePrivateAggregate(fixture.noticeId)
    expect(reviewed?.restrictions[0]).toMatchObject({
      human_review_action: 'reverse',
      lifted_at: null,
    })
    expect(reviewed?.actionIntents).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          copyright_restriction_id: fixture.restrictionId,
          action: 'restore',
          state: 'pending',
        }),
      ]),
    )
    expect(reviewed?.appealReviews).toEqual([
      expect.objectContaining({ id: result.reviewIds[0], action: 'reverse' }),
    ])
    await expect(
      reviewCopyrightAppeal({ ...decision, rationale: 'A replayed rationale.' }),
    ).resolves.toEqual(result)
    await expect(
      reviewCopyrightAppeal({
        ...decision,
        decisions: [{ restrictionId: fixture.restrictionId, action: 'confirm' }],
      }),
    ).rejects.toMatchObject({ status: 409 })
  })

  it('requires a decision for every appealed restriction', async ({ onTestFinished }) => {
    const fixture = await createRestrictedFixture(2)
    const appeal = await createCopyrightAppeal(
      fixture.poster,
      fixture.noticeId,
      crypto.randomUUID(),
      { reason: 'I created both images.', targetIds: fixture.targetIds },
    )
    onTestFinished(overrideDynamicConfigFieldsForTest(copyrightSweepConfig, { batch_size: 1 }))
    const participant = await getCopyrightParticipantNoticeDetail(fixture.noticeId, fixture.poster)
    expect(participant?.respondable_target_ids).toEqual(fixture.targetIds)
    expect(participant?.submissions.map(row => row.id)).toContain(appeal.submission.id)
    await expect(
      reviewCopyrightAppeal({
        submissionId: appeal.submission.id,
        currentUser: fixture.moderator,
        recommendationId: null,
        manualFallbackReason: 'The record is sufficient without an agent recommendation.',
        rationale: 'All appealed restrictions require a single complete decision.',
        decisions: [{ restrictionId: fixture.restrictionIds[0]!, action: 'reverse' }],
      }),
    ).rejects.toMatchObject({ status: 422 })
    const aggregate = await getCopyrightNoticePrivateAggregate(fixture.noticeId)
    expect(aggregate?.restrictions).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: fixture.restrictionIds[0], human_reviewed_at: null }),
        expect.objectContaining({ id: fixture.restrictionIds[1], human_reviewed_at: null }),
      ]),
    )
  })

  it('starts one clock for concurrent counter-notice approvals', async ({ onTestFinished }) => {
    const fixture = await createRestrictedFixture(2)
    const counter = await createCopyrightCounterNotice(
      fixture.poster,
      fixture.noticeId,
      crypto.randomUUID(),
      {
        name: 'Poster',
        address: '1 Main Street',
        telephone: '555-0100',
        consentToFederalJurisdiction: true,
        consentToServiceOfProcess: true,
        goodFaithMisidentificationUnderPenaltyOfPerjury: true,
        electronicSignature: 'Poster',
        targetIds: fixture.targetIds,
      },
    )
    onTestFinished(overrideDynamicConfigFieldsForTest(copyrightSweepConfig, { batch_size: 1 }))
    const url = expect.stringContaining(`/discussion/${fixture.slug}`)
    expect(await getCopyrightSubmissionGuidanceSource(counter.submission.id)).toMatchObject({
      kind: 'counter_notice',
      input: { notice: { restrictedTargetCount: 2 }, targetUrls: [url, url] },
    })
    const review = {
      submissionId: counter.submission.id.toUpperCase(),
      currentUser: fixture.moderator,
      is_accepted: true,
      rationale: 'The structured counter-notice is formally complete.',
    }
    const [result, replay] = await Promise.all([
      reviewCopyrightCounterNotice(review),
      reviewCopyrightCounterNotice(review),
    ])
    expect(replay).toEqual(result)
    expect(result.deadlineId).not.toBeNull()
    const aggregate = await getCopyrightNoticePrivateAggregate(fixture.noticeId)
    expect(aggregate?.deadlines).toEqual([
      expect.objectContaining({
        id: result.deadlineId,
        qualifying_counter_notice_assessment_id: result.assessmentId,
      }),
    ])
    expect(aggregate?.counterNoticeReviews).toEqual([
      expect.objectContaining({
        copyright_notice_submission_assessment_id: result.assessmentId,
        is_accepted: true,
      }),
    ])
    const forwardingIntents = aggregate?.deliveryIntents.filter(
      intent =>
        intent.copyright_notice_submission_id === counter.submission.id &&
        intent.delivery_kind === 'counter_notice_forwarding' &&
        intent.channel === 'email',
    )
    expect(forwardingIntents).toHaveLength(1)
    const forwarding = forwardingIntents?.[0]
    if (!forwarding) throw new Error('counter-notice forwarding was not queued')
    const delivery = await prepareCopyrightEmailDelivery(forwarding.id)
    expect(delivery.recipientEmail).toBe('claimant@example.test')
    expect(delivery.text).toContain(`Target ID: ${fixture.targetId}`)
    expect(delivery.text).toContain('Hosted URL:')
    expect(delivery.text).toContain('Name: Poster')
    expect(delivery.text).toContain('Address: 1 Main Street')
    expect(delivery.text).toContain('Telephone: 555-0100')
    expect(delivery.text).toContain('Statement under penalty of perjury:')
    expect(delivery.text).toContain('Consent to federal jurisdiction:')
    expect(delivery.text).toContain('if my address is outside the United States')
    expect(delivery.text).toContain('Consent to service of process:')
    expect(delivery.text).toContain('Electronic signature: Poster')
    await expect(
      reviewCopyrightCounterNotice({ ...review, rationale: 'A replayed rationale.' }),
    ).resolves.toEqual(result)
    await expect(
      reviewCopyrightCounterNotice({ ...review, is_accepted: false }),
    ).rejects.toMatchObject({ status: 409 })
  })
})
