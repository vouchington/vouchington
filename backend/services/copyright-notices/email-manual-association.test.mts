import { beforePostgresTransactionQueryForTest } from '@voucha/test-helpers/injected-postgres-transactions'
import { beginTransaction, createTestUser } from '@voucha/test-helpers'
import {
  createCopyrightNoticeForManualAssociation,
  insertCopyrightEmailManualAssociationEvent,
  readCopyrightEmailManualAssociationEvent,
  readCopyrightEmailManualAssociationReview,
} from '@voucha/test-helpers/copyright-email-manual-association'
import { readCopyrightEmailIntakeNoticeLinks } from '@voucha/test-helpers/data-stores/psql/copyright-email-intakes'
import {
  copyrightEmailMessageId,
  copyrightEmailPromotionInput,
  recordThreadedCopyrightEmail,
} from '@voucha/test-helpers/services/copyright-notices/email-thread-cases'
import { describe, expect, it } from 'vitest'
import { associateCopyrightEmailIntakeWithNotice } from './email-manual-association.mts'
import { searchCopyrightNoticeAssociationTargets } from './association-search.mts'
import { promoteCopyrightEmailIntake } from './email-promotion.mts'
import { publishCopyrightCasePurgeCoverage } from '@voucha/test-helpers/services/copyright-notices/retention-case-purge-fixture'
import { purgeCopyrightCase } from './retention-case-purge-page.mts'
import { linkCopyrightEmailIntakeToNotice } from '@voucha/test-helpers/copyright-email-intake-link'

async function createManualReply(): Promise<{ id: string }> {
  const reply = await recordThreadedCopyrightEmail({
    messageId: copyrightEmailMessageId(),
    replyReferences: [copyrightEmailMessageId()],
  })
  return { id: reply.intakeId }
}

describe('manual copyright email association', () => {
  it('does not strand a reply on a UK notice that cannot admit correspondence', async () => {
    const moderator = await createTestUser({ extraRoles: ['moderator'] })
    const intake = await createManualReply()
    const noticeId = await createCopyrightNoticeForManualAssociation(true, 'uk')

    expect(
      (await searchCopyrightNoticeAssociationTargets(moderator, 'Claimant')).copyright_notices.some(
        notice => notice.id === noticeId,
      ),
    ).toBe(false)
    await expect(
      associateCopyrightEmailIntakeWithNotice(moderator, intake.id, noticeId),
    ).rejects.toMatchObject({ status: 422 })
    expect(await readCopyrightEmailIntakeNoticeLinks(intake.id)).toEqual([])
    expect(await readCopyrightEmailManualAssociationReview(intake.id)).toEqual([])
    expect(await readCopyrightEmailManualAssociationEvent(intake.id)).toEqual([])
  })

  it('does not strand a reply on an other-jurisdiction notice', async () => {
    const moderator = await createTestUser({ extraRoles: ['moderator'] })
    const intake = await createManualReply()
    const noticeId = await createCopyrightNoticeForManualAssociation(true, 'other')

    expect(
      (await searchCopyrightNoticeAssociationTargets(moderator, 'Claimant')).copyright_notices.some(
        notice => notice.id === noticeId,
      ),
    ).toBe(false)
    await expect(
      associateCopyrightEmailIntakeWithNotice(moderator, intake.id, noticeId),
    ).rejects.toMatchObject({ status: 422 })
    expect(await readCopyrightEmailIntakeNoticeLinks(intake.id)).toEqual([])
    expect(await readCopyrightEmailManualAssociationReview(intake.id)).toEqual([])
    expect(await readCopyrightEmailManualAssociationEvent(intake.id)).toEqual([])
  })

  it('lets staff attach a reply with stripped headers as pending correspondence', async () => {
    const moderator = await createTestUser({ extraRoles: ['moderator'] })
    const initial = await recordThreadedCopyrightEmail({
      messageId: copyrightEmailMessageId(),
      replyReferences: [],
    })
    const noticeId = await createCopyrightNoticeForManualAssociation()
    await associateCopyrightEmailIntakeWithNotice(moderator, initial.intakeId, noticeId)
    expect(await readCopyrightEmailManualAssociationReview(initial.intakeId)).toEqual([
      { copyright_notice_id: noticeId, action: 'pending' },
    ])
    await expect(
      promoteCopyrightEmailIntake(await copyrightEmailPromotionInput(moderator, initial.intakeId)),
    ).rejects.toMatchObject({ status: 409 })
  })

  it('does not attach an intake after a competing case purge commits', async () => {
    const moderator = await createTestUser({ extraRoles: ['moderator'] })
    const intake = await createManualReply()
    const noticeId = await createCopyrightNoticeForManualAssociation()
    await publishCopyrightCasePurgeCoverage(noticeId)
    const dispose = beforePostgresTransactionQueryForTest(
      'lockCopyrightCaseForWrite',
      values => values.includes(noticeId),
      async () => {
        await expect(
          purgeCopyrightCase(noticeId, new Date('2100-01-01T12:00:00.000Z')),
        ).resolves.toBe(true)
      },
    )
    try {
      await expect(
        associateCopyrightEmailIntakeWithNotice(moderator, intake.id, noticeId),
      ).rejects.toMatchObject({ status: 404 })
    } finally {
      dispose()
    }
    expect(await readCopyrightEmailIntakeNoticeLinks(intake.id)).toEqual([])
    expect(await readCopyrightEmailManualAssociationEvent(intake.id)).toEqual([])
  })

  it('links one intake to an existing case and records actor, case, intake, and pending review', async () => {
    const moderator = await createTestUser({ extraRoles: ['moderator'] })
    const intake = await createManualReply()
    const noticeId = await createCopyrightNoticeForManualAssociation()

    await expect(
      associateCopyrightEmailIntakeWithNotice(moderator, intake.id, noticeId),
    ).resolves.toEqual({
      copyright_notice: { id: noticeId },
      copyright_email_intake: { id: intake.id },
    })
    expect(await readCopyrightEmailIntakeNoticeLinks(intake.id)).toEqual([
      { copyright_notice_id: noticeId, link_kind: 'thread' },
    ])
    expect(await readCopyrightEmailManualAssociationReview(intake.id)).toEqual([
      { copyright_notice_id: noticeId, action: 'pending' },
    ])
    expect(await readCopyrightEmailManualAssociationEvent(intake.id)).toEqual([
      {
        copyright_notice_id: noticeId,
        changed_by_id: moderator.id,
        copyright_notice_email_intake_id: intake.id,
      },
    ])
  })

  it('requires the real link pair and a retained staff actor for the lifecycle event', async () => {
    const moderator = await createTestUser({ extraRoles: ['moderator'] })
    const intake = await createManualReply()
    const noticeId = await createCopyrightNoticeForManualAssociation()

    await expect(
      insertCopyrightEmailManualAssociationEvent(noticeId, intake.id, moderator.id),
    ).rejects.toMatchObject({ code: '23503' })
    await associateCopyrightEmailIntakeWithNotice(moderator, intake.id, noticeId)
    await expect(
      insertCopyrightEmailManualAssociationEvent(noticeId, intake.id, null),
    ).rejects.toMatchObject({ code: '23514' })
  })

  it('returns 404 for a missing case without linking its owned intake', async () => {
    const moderator = await createTestUser({ extraRoles: ['moderator'] })
    const intake = await createManualReply()
    const missingNoticeId = crypto.randomUUID()
    await expect(
      associateCopyrightEmailIntakeWithNotice(moderator, intake.id, missingNoticeId),
    ).rejects.toMatchObject({ status: 404 })
    expect(await readCopyrightEmailIntakeNoticeLinks(intake.id)).toEqual([])
    expect(await readCopyrightEmailManualAssociationEvent(intake.id)).toEqual([])
  })

  it('returns the stable conflict when a thread link commits before the generation wait', async () => {
    const moderator = await createTestUser({ extraRoles: ['moderator'] })
    const intake = await createManualReply()
    const noticeId = await createCopyrightNoticeForManualAssociation()
    await using threading = await beginTransaction()
    let reviewsFromThreading: Awaited<
      ReturnType<typeof readCopyrightEmailManualAssociationReview>
    > = []
    const dispose = beforePostgresTransactionQueryForTest(
      'lockCopyrightCaseForWrite',
      values => values.includes(noticeId),
      async () => {
        expect(
          await linkCopyrightEmailIntakeToNotice(
            { intakeId: intake.id, noticeId, linkKind: 'thread' },
            threading,
          ),
        ).toBe(true)
        await threading.commit()
        reviewsFromThreading = await readCopyrightEmailManualAssociationReview(intake.id)
      },
    )
    try {
      await expect(
        associateCopyrightEmailIntakeWithNotice(moderator, intake.id, noticeId),
      ).rejects.toMatchObject({ status: 409, code: 'copyright_email_thread_changed' })
    } finally {
      dispose()
    }
    expect(await readCopyrightEmailIntakeNoticeLinks(intake.id)).toEqual([
      { copyright_notice_id: noticeId, link_kind: 'thread' },
    ])
    expect(await readCopyrightEmailManualAssociationReview(intake.id)).toEqual(reviewsFromThreading)
    expect(await readCopyrightEmailManualAssociationEvent(intake.id)).toEqual([])
  })
})
