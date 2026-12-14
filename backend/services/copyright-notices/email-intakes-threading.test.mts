import { PASSING_COPYRIGHT_EMAIL_SES_VERDICTS } from '@voucha/test-helpers/services/copyright-notices/email-ses-verdicts'
import { describe, expect, it } from 'vitest'
import {
  createTestUser,
  insertTestImage,
  insertTestPost,
  insertTestPostImage,
} from '@voucha/test-helpers'
import {
  createCopyrightEmailIntake,
  getCopyrightStaffEmailIntake,
  recordCopyrightEmailParse,
} from './index.mts'
import { associateCopyrightEmailIntakeWithNotice } from './email-manual-association.mts'
import { promoteCopyrightEmailIntake } from './email-promotion.mts'

describe('copyright email intake threading', () => {
  it('keeps an early reply unresolved until staff links it to its case', async () => {
    const moderatorRecord = await createTestUser()
    const moderator = { ...moderatorRecord, roles: ['moderator'] } as typeof moderatorRecord
    const poster = await createTestUser()
    const postId = await insertTestPost({
      title: `Copyright early reply ${crypto.randomUUID()}`,
      slug: `copyright-early-reply-${crypto.randomUUID()}`,
      createdById: poster.id,
      markdown: 'image',
    })
    const imageId = await insertTestImage(poster.id)
    const placementId = await insertTestPostImage({ postId, imageId })
    const sesMessageId = `ses-early-reply-${crypto.randomUUID()}`
    const { intake } = await createCopyrightEmailIntake({
      sesMessageId,
      receivedAt: new Date(),
      rawStorageKey: `email/${sesMessageId}/original.eml`,
      rawSha256: Buffer.alloc(32, 9),
      rawMimeType: 'message/rfc822',
      rawByteSize: 12,
      sesVerdicts: PASSING_COPYRIGHT_EMAIL_SES_VERDICTS,
    })
    const rootMessageId = `root-${crypto.randomUUID()}@example.test`
    await recordCopyrightEmailParse(intake, {
      status: 'succeeded',
      fromEmail: `poster-${crypto.randomUUID()}@example.test`,
      subject: 'Re: Copyright notice',
      bodyText: 'This reply arrived before the original message.',
      messageId: `<${crypto.randomUUID()}@example.test>`,
      replyReferences: [`<${rootMessageId}>`],
      attachments: [],
    })

    await expect(
      promoteCopyrightEmailIntake(
        makePromotionInput(moderator, intake.id, postId, imageId, placementId),
      ),
    ).rejects.toThrow('Associate this reply with its existing copyright case first')

    const rootSesMessageId = `ses-root-${crypto.randomUUID()}`
    const { intake: rootIntake } = await createCopyrightEmailIntake({
      sesMessageId: rootSesMessageId,
      receivedAt: new Date(),
      rawStorageKey: `email/${rootSesMessageId}/original.eml`,
      rawSha256: Buffer.alloc(32, 10),
      rawMimeType: 'message/rfc822',
      rawByteSize: 12,
      sesVerdicts: PASSING_COPYRIGHT_EMAIL_SES_VERDICTS,
    })
    await recordCopyrightEmailParse(rootIntake, {
      status: 'succeeded',
      fromEmail: 'claimant@example.test',
      subject: 'Copyright notice',
      bodyText: 'The original copyright notice.',
      messageId: `<${rootMessageId}>`,
      replyReferences: [],
      attachments: [],
    })
    const promoted = await promoteCopyrightEmailIntake(
      makePromotionInput(moderator, rootIntake.id, postId, imageId, placementId),
    )

    await expect(getCopyrightStaffEmailIntake(intake.id, moderator)).resolves.toMatchObject({
      review_path: 'unresolved_thread',
      linked_notice: null,
    })
    await associateCopyrightEmailIntakeWithNotice(moderator, intake.id, promoted.noticeId)

    await expect(getCopyrightStaffEmailIntake(intake.id, moderator)).resolves.toMatchObject({
      review_path: 'matched_thread',
      linked_notice: { id: promoted.noticeId },
    })

    const spoofedMessageId = `spoofed-${crypto.randomUUID()}@example.test`
    await expect(
      recordCopyrightEmailParse(intake, {
        status: 'succeeded',
        fromEmail: 'attacker@example.test',
        subject: 'Changed replay headers',
        bodyText: 'The immutable first parse still owns this reply.',
        messageId: `<${spoofedMessageId}>`,
        replyReferences: ['<not-the-original-root@example.test>'],
        attachments: [],
      }),
    ).resolves.toBeNull()

    const spoofReplySesId = `ses-spoof-reply-${crypto.randomUUID()}`
    const { intake: spoofReply } = await createCopyrightEmailIntake({
      sesMessageId: spoofReplySesId,
      receivedAt: new Date(),
      rawStorageKey: `email/${spoofReplySesId}/original.eml`,
      rawSha256: Buffer.alloc(32, 11),
      rawMimeType: 'message/rfc822',
      rawByteSize: 12,
      sesVerdicts: PASSING_COPYRIGHT_EMAIL_SES_VERDICTS,
    })
    await expect(
      recordCopyrightEmailParse(spoofReply, {
        status: 'succeeded',
        fromEmail: 'attacker@example.test',
        subject: 'Re: spoofed message',
        bodyText: 'This references only the altered replay header.',
        messageId: `<${crypto.randomUUID()}@example.test>`,
        replyReferences: [`<${spoofedMessageId}>`],
        attachments: [],
      }),
    ).resolves.toBeNull()
  })
})

function makePromotionInput(
  currentUser: Awaited<ReturnType<typeof createTestUser>>,
  intakeId: string,
  postId: string,
  imageId: string,
  placementId: string,
) {
  return {
    currentUser,
    intakeId,
    recommendationId: null,
    manualFallbackReason: 'The agent recommendation is unavailable.',
    jurisdiction: 'us_dmca' as const,
    claimantDisplayName: null,
    claimantContact: 'claimant@example.test',
    claimantEmail: 'claimant@example.test',
    workDescription: 'Original photograph',
    goodFaithBelief: true,
    accuracyAuthorityUnderPenaltyOfPerjury: true,
    electronicSignature: 'Claimant',
    targets: [
      {
        placementId,
        placementRevision: 1,
        imageId,
        bindingFamily: 'post' as const,
        hostedUseUrl: `https://voucha.ai/posts/${postId}`,
      },
    ],
    rationale: 'The root email is a complete statutory notice.',
  }
}
