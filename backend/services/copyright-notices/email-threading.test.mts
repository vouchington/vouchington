import { findOutboundCopyrightEmailThreadMatch } from './email-threading-outbound.mts'
import { normalizedCopyrightEmailReplyValues } from './email-thread-references.mts'
import {
  copyrightEmailMessageId,
  promoteInitialCopyrightEmail,
  recordThreadedCopyrightEmail,
} from '@voucha/test-helpers/services/copyright-notices/email-thread-cases'
import { PASSING_COPYRIGHT_EMAIL_SES_VERDICTS } from '@voucha/test-helpers/services/copyright-notices/email-ses-verdicts'
import { describe, expect, it } from 'vitest'
import {
  createTestUser,
  insertTestImage,
  insertTestPost,
  insertTestPostImage,
} from '@voucha/test-helpers'
import { createCopyrightEmailIntake, markCopyrightDeliveryIntentSent } from './index.mts'
import { getCopyrightStaffEmailIntake } from './read-models-staff-email-intake.mts'
import { rejectCopyrightEmailIntake } from './email-rejection.mts'
import { createOutboundCopyrightCorrespondence } from './correspondence.mts'
import { claimCopyrightDeliveryIntent, createCopyrightDeliveryIntent } from './delivery-intents.mts'
import { createCopyrightNoticeAggregate } from '@voucha/test-helpers/services/copyright-notices/create-notice-aggregate'
import { getCopyrightNoticePrivateAggregate } from '@voucha/test-helpers/services/copyright-notices/private-aggregate'
import { useCopyrightEvidenceBucket } from '@voucha/test-helpers/services/copyright-notices/retention-evidence-bucket'
import {
  publishCopyrightCasePurgeCoverage,
  useCopyrightCasePurgePageSize,
} from '@voucha/test-helpers/services/copyright-notices/retention-case-purge-fixture'
import { sendAllCopyrightDeliveries } from '@voucha/test-helpers/services/copyright-notices/retention-deliveries'
import { appendCopyrightSubmissionAssessment } from './compliance.mts'
import { rejectCopyrightEmailCorrespondence } from './email-correspondence-rejection.mts'
import { purgeCopyrightCase } from './retention-case-purge-page.mts'
import { associateCopyrightEmailIntakeWithNotice } from './email-manual-association.mts'
import { recordCopyrightEmailParse } from './email-intake-parses.mts'
import { searchCopyrightStaffEmailIntakes } from './read-models-staff-email-intakes.mts'

describe('copyright email threading', () => {
  useCopyrightEvidenceBucket()
  const setPageSize = useCopyrightCasePurgePageSize()

  it('links several sent messages for the same notice without an inbound ancestor', async () => {
    const moderator = await createTestUser({ extraRoles: ['moderator'] })
    const { noticeId } = await promoteInitialCopyrightEmail({
      moderator,
      messageId: copyrightEmailMessageId(),
    })
    const first = await sendStatusUpdate(noticeId)
    const second = await sendStatusUpdate(noticeId)
    expect(first).toMatchObject({ claimState: 'claimed', sent: true })
    expect(second).toMatchObject({ claimState: 'claimed', sent: true })
    const reply = await recordThreadedCopyrightEmail({
      messageId: copyrightEmailMessageId(),
      inReplyTo: [`<${second.messageId}@email.amazonses.com>`],
      replyReferences: [`<${first.messageId}@us-west-2.amazonses.com>`],
    })
    expect(reply.match).toEqual({
      noticeId,
      matchedIntakeId: null,
      matchedReference: `${second.messageId}@email.amazonses.com`,
    })
  })

  it('leaves the intake unlinked when sent messages identify different notices', async () => {
    const moderator = await createTestUser({ extraRoles: ['moderator'] })
    const messageId = copyrightEmailMessageId()
    const owner = await promoteInitialCopyrightEmail({ moderator, messageId })
    const other = await promoteInitialCopyrightEmail({
      moderator,
      messageId: copyrightEmailMessageId(),
    })
    const first = await sendStatusUpdate(owner.noticeId)
    const second = await sendStatusUpdate(other.noticeId)
    expect(first).toMatchObject({ claimState: 'claimed', sent: true })
    expect(second).toMatchObject({ claimState: 'claimed', sent: true })
    const reply = await recordThreadedCopyrightEmail({
      messageId: copyrightEmailMessageId(),
      inReplyTo: [messageId],
      replyReferences: [
        `<${first.messageId}@email.amazonses.com>`,
        `<${second.messageId}@us-west-2.amazonses.com>`,
      ],
    })
    expect(reply.match).toBeNull()
    await expect(getCopyrightStaffEmailIntake(reply.intakeId, moderator)).resolves.toMatchObject({
      linked_notice: null,
    })
  })

  it('links a reply to a sent outbound copyright email to its case for human review', async () => {
    const [moderatorRecord, poster] = await Promise.all([createTestUser(), createTestUser()])
    const moderator = { ...moderatorRecord, roles: ['moderator'] } as typeof moderatorRecord
    const postId = await insertTestPost({
      title: `Copyright outbound thread ${crypto.randomUUID()}`,
      slug: `copyright-outbound-thread-${crypto.randomUUID()}`,
      createdById: poster.id,
      markdown: 'image',
    })
    const imageId = await insertTestImage(poster.id)
    const placementId = await insertTestPostImage({ postId, imageId })
    const notice = await createCopyrightNoticeAggregate({
      jurisdiction: 'us_dmca',
      receivedAt: new Date(),
      claimantUserId: null,
      claimantDisplayName: null,
      claimantContactCiphertext: `ciphertext-${crypto.randomUUID()}`,
      workDescription: 'Original photograph',
      policyVersion: 'test-v1',
      initialSubmission: { kind: 'notice', sourceKind: 'email', bodyCiphertext: 'ciphertext' },
      targets: [
        {
          placementId,
          placementRevision: 1,
          imageId,
          bindingFamily: 'post',
          hostedUseUrl: `https://voucha.ai/posts/${postId}`,
        },
      ],
    })
    const { messageId: outboundMessageId, claimState, sent } = await sendStatusUpdate(notice.id)
    expect(claimState).toBe('claimed')
    expect(sent).toBe(true)
    const matchReply = (inReplyTo: string) =>
      findOutboundCopyrightEmailThreadMatch(
        normalizedCopyrightEmailReplyValues({ inReplyTo: [inReplyTo], references: [] }),
      )
    const directMatch = { noticeId: notice.id, matchedIntakeId: null }
    expect(await matchReply(outboundMessageId)).toEqual({
      ...directMatch,
      matchedReference: outboundMessageId,
    })
    expect(await matchReply(`<${outboundMessageId}@email.amazonses.com.example.test>`)).toBeNull()
    const sesMessageId = `ses-inbound-${crypto.randomUUID()}`
    const inboundMessageId = `<${crypto.randomUUID()}@example.test>`
    const { intake } = await createCopyrightEmailIntake({
      sesMessageId,
      receivedAt: new Date(),
      rawStorageKey: `email/${sesMessageId}/original.eml`,
      rawSha256: Buffer.alloc(32, 7),
      rawMimeType: 'message/rfc822',
      rawByteSize: 12,
      sesVerdicts: PASSING_COPYRIGHT_EMAIL_SES_VERDICTS,
    })

    const first = await recordCopyrightEmailParse(intake, {
      status: 'succeeded',
      fromEmail: 'claimant@example.test',
      subject: 'Re: Copyright notice',
      bodyText: 'Please provide more details.',
      messageId: inboundMessageId,
      inReplyTo: [`<${outboundMessageId}@email.amazonses.com>`],
      replyReferences: [],
      attachments: [],
    })
    expect(first).toEqual({
      noticeId: notice.id,
      matchedIntakeId: null,
      matchedReference: `${outboundMessageId}@email.amazonses.com`,
    })
    await expect(
      rejectCopyrightEmailIntake({
        currentUser: moderator,
        intakeId: intake.id,
        recommendationId: null,
        manualFallbackReason: 'The extraction agent was unavailable.',
        rationale: 'This is correspondence, not a new notice.',
      }),
    ).rejects.toThrow('Thread-linked copyright email cannot be rejected as an initial intake')

    const replySesMessageId = `ses-inbound-reply-${crypto.randomUUID()}`
    const { intake: reply } = await createCopyrightEmailIntake({
      sesMessageId: replySesMessageId,
      receivedAt: new Date(),
      rawStorageKey: `email/${replySesMessageId}/original.eml`,
      rawSha256: Buffer.alloc(32, 8),
      rawMimeType: 'message/rfc822',
      rawByteSize: 12,
      sesVerdicts: PASSING_COPYRIGHT_EMAIL_SES_VERDICTS,
    })
    const second = await recordCopyrightEmailParse(reply, {
      status: 'succeeded',
      fromEmail: 'claimant@example.test',
      subject: 'Re: Copyright notice',
      bodyText: 'This follows up on the prior correspondence.',
      messageId: `<${crypto.randomUUID()}@example.test>`,
      replyReferences: [inboundMessageId],
      attachments: [],
    })
    expect(second).toBeNull()
    const queue = await searchCopyrightStaffEmailIntakes(moderator, {
      intakeIds: [reply.id],
      limit: 5,
    })
    expect(queue.intakes).toEqual([
      expect.objectContaining({
        id: reply.id,
        review_path: 'unresolved_thread',
        linked_notice_id: null,
      }),
    ])
    await associateCopyrightEmailIntakeWithNotice(moderator, reply.id, notice.id)
    await expect(getCopyrightStaffEmailIntake(reply.id, moderator)).resolves.toMatchObject({
      review_path: 'matched_thread',
      linked_notice: { id: notice.id },
    })

    await rejectCopyrightEmailCorrespondence({
      currentUser: moderator,
      intakeId: intake.id,
      kind: 'supplement',
      recommendationId: null,
      manualFallbackReason: 'Resolved prior to case purge.',
      rationale: 'Thread correspondence resolved.',
    })
    await rejectCopyrightEmailCorrespondence({
      currentUser: moderator,
      intakeId: reply.id,
      kind: 'supplement',
      recommendationId: null,
      manualFallbackReason: 'Resolved prior to case purge.',
      rationale: 'Thread correspondence resolved.',
    })
    const aggregate = await getCopyrightNoticePrivateAggregate(notice.id)
    const initialSubmission = aggregate?.submissions.find(item => item.kind === 'notice')
    if (!initialSubmission) throw new Error('Expected initial copyright notice submission')
    await appendCopyrightSubmissionAssessment({
      submissionId: initialSubmission.id,
      assessedAt: new Date(),
      currentUser: moderator,
      substantiallyCompliant: true,
    })
    await sendAllCopyrightDeliveries(notice.id)
    await publishCopyrightCasePurgeCoverage(notice.id)
    await setPageSize(100)
    const purged = await purgeCopyrightCase(notice.id, new Date('2100-01-01T12:00:00.000Z'))
    expect(purged === true || purged === 'more').toBe(true)
    const remainingPurged =
      purged === 'more'
        ? await purgeCopyrightCase(notice.id, new Date('2100-01-01T12:00:00.000Z'))
        : false
    expect(remainingPurged).toBe(false)
    const afterErasureSesId = `ses-after-erasure-${crypto.randomUUID()}`
    const { intake: afterErasure } = await createCopyrightEmailIntake({
      sesMessageId: afterErasureSesId,
      receivedAt: new Date(),
      rawStorageKey: `email/${afterErasureSesId}/original.eml`,
      rawSha256: Buffer.alloc(32, 3),
      rawMimeType: 'message/rfc822',
      rawByteSize: 12,
      sesVerdicts: PASSING_COPYRIGHT_EMAIL_SES_VERDICTS,
    })
    const erasedReply = await recordCopyrightEmailParse(afterErasure, {
      status: 'succeeded',
      fromEmail: 'claimant@example.test',
      subject: 'Re: erased copyright notice',
      bodyText: 'This is a new inbound reply.',
      messageId: `<${crypto.randomUUID()}@example.test>`,
      replyReferences: [`<${outboundMessageId}>`],
      attachments: [],
    })
    expect(erasedReply).toBeNull()
    await expect(getCopyrightStaffEmailIntake(afterErasure.id, moderator)).resolves.toMatchObject({
      review_path: 'unresolved_thread',
      linked_notice: null,
    })
  })
})

async function sendStatusUpdate(noticeId: string) {
  const correspondence = await createOutboundCopyrightCorrespondence({
    noticeId,
    submissionId: null,
    correspondenceKind: 'status_update',
    compositionKind: 'deterministic_template',
    bodyCiphertext: `body-${crypto.randomUUID()}`,
    draftedById: null,
  })
  const intent = await createCopyrightDeliveryIntent({
    noticeId,
    submissionId: null,
    correspondenceId: correspondence.id,
    recipientUserId: null,
    recipientRole: 'claimant',
    deliveryKind: 'status_update',
    channel: 'email',
    idempotencyKey: `outbound-thread-${crypto.randomUUID()}`,
    recipientEmail: `claimant-${crypto.randomUUID()}@example.test`,
  })
  const outboundMessageId = `ses-outbound-${crypto.randomUUID()}`
  const claim = await claimCopyrightDeliveryIntent(intent.id)
  const sent =
    claim?.state === 'claimed' &&
    (await markCopyrightDeliveryIntentSent({
      intentId: intent.id,
      leaseToken: claim.lease_token,
      sesMessageId: outboundMessageId,
    }))
  return { messageId: outboundMessageId, claimState: claim?.state, sent }
}
