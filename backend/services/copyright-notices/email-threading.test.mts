import { createUnparsedCopyrightEmailIntake } from '@voucha/test-helpers/copyright-email-intake-fixtures'
import { findOutboundCopyrightEmailThreadMatch } from './email-threading-outbound.mts'
import { normalizedCopyrightEmailReplyValues } from './email-thread-references.mts'
import { describe, expect, it } from 'vitest'
import {
  createTestUser,
  insertTestImage,
  insertTestPost,
  insertTestPostImage,
} from '@voucha/test-helpers'
import { markCopyrightDeliveryIntentSent } from './index.mts'
import { getCopyrightStaffEmailIntake } from './read-models-staff-email-intake.mts'
import { rejectCopyrightEmailIntake } from './email-rejection.mts'
import { createOutboundCopyrightCorrespondence } from './correspondence.mts'
import { claimCopyrightDeliveryIntent, createCopyrightDeliveryIntent } from './delivery-intents.mts'
import { createCopyrightNoticeAggregate } from '@voucha/test-helpers/services/copyright-notices/create-notice-aggregate'
import {
  copyrightEmailMessageId,
  promoteInitialCopyrightEmail,
  recordThreadedCopyrightEmail,
} from '@voucha/test-helpers/services/copyright-notices/email-thread-cases'
import { markTestCopyrightNoticeErasedAndCommit } from '@voucha/test-helpers/copyright-email-manual-association'
import { parseOrAssertSerializableRollback } from '@voucha/test-helpers/copyright-email-thread-serialization'

describe('copyright email threading', () => {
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

  it('blocks an inbound match when sent messages identify different notices', async () => {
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
    const delivery = await sendStatusUpdate(notice.id)
    expect(delivery).toMatchObject({ claimState: 'claimed', sent: true })
    const outboundMessageId = delivery.messageId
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
    const sesReference = `${outboundMessageId}@email.amazonses.com`
    expect(await matchReply(`<${sesReference}>`)).toEqual({
      ...directMatch,
      matchedReference: sesReference,
    })

    const inboundMessageId = `<${crypto.randomUUID()}@example.test>`
    const intake = await createUnparsedCopyrightEmailIntake()

    const first = await parseOrAssertSerializableRollback(intake, {
      status: 'succeeded',
      fromEmail: 'claimant@example.test',
      subject: 'Re: Copyright notice',
      bodyText: 'Please provide more details.',
      messageId: inboundMessageId,
      replyReferences: [`<${outboundMessageId}@us-west-2.amazonses.com>`],
      attachments: [],
    })
    if (first.conflict) return
    expect(first.match).toEqual({
      noticeId: notice.id,
      matchedIntakeId: null,
      matchedReference: `${outboundMessageId}@us-west-2.amazonses.com`,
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

    const reply = await createUnparsedCopyrightEmailIntake()
    const second = await parseOrAssertSerializableRollback(reply, {
      status: 'succeeded',
      fromEmail: 'claimant@example.test',
      subject: 'Re: Copyright notice',
      bodyText: 'This follows up on the prior correspondence.',
      messageId: `<${crypto.randomUUID()}@example.test>`,
      replyReferences: [inboundMessageId],
      attachments: [],
    })
    if (second.conflict) return
    expect(second.match).toMatchObject({
      noticeId: notice.id,
      matchedIntakeId: intake.id,
      matchedReference: inboundMessageId.slice(1, -1),
    })

    const waitingMessageId = `<${crypto.randomUUID()}@example.test>`
    const waiting = await createUnparsedCopyrightEmailIntake()
    const waitingResult = await parseOrAssertSerializableRollback(waiting, {
      status: 'succeeded',
      fromEmail: 'claimant@example.test',
      subject: 'Copyright notice',
      bodyText: 'This notice is not a case yet.',
      messageId: waitingMessageId,
      replyReferences: [],
      attachments: [],
    })
    if (waitingResult.conflict) return
    expect(waitingResult.match).toBeNull()
    const mixed = await createUnparsedCopyrightEmailIntake()
    const mixedResult = await parseOrAssertSerializableRollback(mixed, {
      status: 'succeeded',
      fromEmail: 'claimant@example.test',
      subject: 'Re: Copyright notice',
      bodyText: 'This names both the sent mail and a notice that is not a case yet.',
      messageId: `<${crypto.randomUUID()}@example.test>`,
      replyReferences: [`<${outboundMessageId}>`, waitingMessageId],
      attachments: [],
    })
    if (mixedResult.conflict) return
    expect(mixedResult.match).toBeNull()
    await expect(getCopyrightStaffEmailIntake(mixed.id, moderator)).resolves.toMatchObject({
      review_path: 'unresolved_thread',
      linked_notice: null,
    })

    const messageA = `<${crypto.randomUUID()}@example.test>`
    const messageB = `<${crypto.randomUUID()}@example.test>`
    const replyC = await createUnparsedCopyrightEmailIntake()
    const replyCResult = await parseOrAssertSerializableRollback(replyC, {
      status: 'succeeded',
      fromEmail: 'claimant@example.test',
      subject: 'Re: Copyright notice',
      bodyText: 'This arrived before the message it answers.',
      messageId: `<${crypto.randomUUID()}@example.test>`,
      replyReferences: [messageB],
      attachments: [],
    })
    if (replyCResult.conflict) return
    expect(replyCResult.match).toBeNull()
    const replyB = await createUnparsedCopyrightEmailIntake()
    const replyBResult = await parseOrAssertSerializableRollback(replyB, {
      status: 'succeeded',
      fromEmail: 'claimant@example.test',
      subject: 'Re: Copyright notice',
      bodyText: 'This answers the sent mail and names a notice that is not a case yet.',
      messageId: messageB,
      replyReferences: [`<${outboundMessageId}>`, messageA],
      attachments: [],
    })
    if (replyBResult.conflict) return
    expect(replyBResult.match).toMatchObject({ noticeId: notice.id })
    const promoter = await createTestUser({ extraRoles: ['moderator'] })
    const promotedA = await promoteInitialCopyrightEmail({
      moderator: promoter,
      messageId: messageA,
    })

    await expect(getCopyrightStaffEmailIntake(replyB.id, promoter)).resolves.toMatchObject({
      review_path: 'matched_thread',
      linked_notice: { id: notice.id },
    })
    await expect(getCopyrightStaffEmailIntake(replyC.id, promoter)).resolves.toMatchObject({
      review_path: 'ancestor_notice_conflict',
      linked_notice: null,
    })
    expect(promotedA.noticeId).not.toBe(notice.id)

    await markTestCopyrightNoticeErasedAndCommit(notice.id)
    const afterErasure = await createUnparsedCopyrightEmailIntake()
    const erasedReply = await parseOrAssertSerializableRollback(afterErasure, {
      status: 'succeeded',
      fromEmail: 'claimant@example.test',
      subject: 'Re: erased copyright notice',
      bodyText: 'This is a new inbound reply.',
      messageId: `<${crypto.randomUUID()}@example.test>`,
      replyReferences: [`<${outboundMessageId}>`],
      attachments: [],
    })
    if (erasedReply.conflict) return
    expect(erasedReply.match).toBeNull()
    await expect(getCopyrightStaffEmailIntake(afterErasure.id, promoter)).resolves.toMatchObject({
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
