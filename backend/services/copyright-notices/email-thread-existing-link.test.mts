import { eraseTestCopyrightEmailIntakeOriginal } from '@voucha/test-helpers/copyright-email-intake-retention'
import { linkCopyrightEmailIntakeToNotice } from '@voucha/test-helpers/copyright-email-intake-link'
import { readTestCopyrightGuestEventClocks } from '@voucha/test-helpers/copyright-guest-filing-constraints'
import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { linkTestCopyrightEmailIntake } from '@voucha/test-helpers/copyright-operational-email-retention'
import { readCopyrightIntakeRetentionState } from '@voucha/test-helpers/copyright-email-retention-state'
import { readCopyrightEmailIntakeNoticeLinks } from '@voucha/test-helpers/data-stores/psql/copyright-email-intakes'
import { createUnparsedCopyrightEmailIntake } from '@voucha/test-helpers/copyright-email-intake-fixtures'
import { createRetentionMinimalCase } from '@voucha/test-helpers/services/copyright-notices/retention-minimal-case'
import { createOutboundCopyrightCorrespondence } from './correspondence.mts'
import {
  claimCopyrightDeliveryIntent,
  createCopyrightDeliveryIntent,
  markCopyrightDeliveryIntentSent,
} from './delivery-intents.mts'
import { createCopyrightEmailIntake, ErasedCopyrightEmailIntakeReplay } from './email-intakes.mts'
import { PASSING_COPYRIGHT_EMAIL_SES_VERDICTS } from '@voucha/test-helpers/services/copyright-notices/email-ses-verdicts'
import { recordCopyrightEmailParse } from './email-intake-parses.mts'

describe('copyright email thread ownership', () => {
  it('keeps committed parse references and the existing case link on changed-header replay', async () => {
    const source = await createRetentionMinimalCase()
    const owner = await createRetentionMinimalCase()
    const correspondence = await createOutboundCopyrightCorrespondence({
      noticeId: source.noticeId,
      submissionId: null,
      correspondenceKind: 'status_update',
      compositionKind: 'deterministic_template',
      bodyCiphertext: `body-${randomUUID()}`,
      draftedById: null,
    })
    const intent = await createCopyrightDeliveryIntent({
      noticeId: source.noticeId,
      submissionId: null,
      correspondenceId: correspondence.id,
      recipientUserId: null,
      recipientRole: 'claimant',
      deliveryKind: 'status_update',
      channel: 'email',
      idempotencyKey: `thread-owner-${randomUUID()}`,
      recipientEmail: `claimant-${randomUUID()}@example.test`,
    })
    const claim = await claimCopyrightDeliveryIntent(intent.id)
    expect(claim?.state).toBe('claimed')
    const outboundMessageId = `ses-owner-${randomUUID()}`
    expect(
      await markCopyrightDeliveryIntentSent({
        intentId: intent.id,
        leaseToken: claim!.lease_token,
        sesMessageId: outboundMessageId,
      }),
    ).toBe(true)

    const reply = await createUnparsedCopyrightEmailIntake(
      new Date(),
      `ses-existing-owner-${randomUUID()}`,
    )
    const parse = {
      status: 'succeeded' as const,
      fromEmail: `claimant-${randomUUID()}@example.test`,
      subject: `Original message ${randomUUID()}`,
      bodyText: `Original body ${randomUUID()}`,
      messageId: `<${randomUUID()}@example.test>`,
      inReplyTo: [] as string[],
      replyReferences: [] as string[],
      autoSubmitted: 'auto-replied',
      attachments: [],
    }
    await expect(recordCopyrightEmailParse(reply, parse)).resolves.toBeNull()
    await linkTestCopyrightEmailIntake(reply.id, owner.noticeId)
    const changedHeaders = {
      ...parse,
      messageId: `<changed-${randomUUID()}@example.test>`,
      inReplyTo: [`<${outboundMessageId}>`],
    }
    const originalLink = [{ copyright_notice_id: owner.noticeId, link_kind: 'thread' }]

    await expect(recordCopyrightEmailParse(reply, changedHeaders)).resolves.toBeNull()
    expect(await readCopyrightEmailIntakeNoticeLinks(reply.id)).toEqual(originalLink)
  })

  it('refuses SES replay after case evidence erasure and keeps the original case link', async () => {
    const owner = await createRetentionMinimalCase()
    const foreign = await createRetentionMinimalCase()
    const intake = await createUnparsedCopyrightEmailIntake(
      new Date(),
      owner.initialEmailSesMessageId,
    )
    expect(
      await linkCopyrightEmailIntakeToNotice({
        intakeId: intake.id,
        noticeId: owner.noticeId,
        linkKind: 'initial',
      }),
    ).toBe(true)
    await eraseTestCopyrightEmailIntakeOriginal(intake.id)
    const before = await readCopyrightIntakeRetentionState(intake.id)
    const clock = await readTestCopyrightGuestEventClocks(owner.noticeId)
    expect(before).toMatchObject({ intakeExists: true, receiptExists: true, hasRawObject: false })
    await expect(
      createCopyrightEmailIntake({
        sesMessageId: intake.amazon_ses_message_id,
        receivedAt: intake.received_at,
        rawStorageKey: intake.raw_storage_key,
        rawSha256: intake.raw_sha256,
        rawMimeType: intake.raw_mime_type,
        rawByteSize: intake.raw_byte_size,
        sesVerdicts: PASSING_COPYRIGHT_EMAIL_SES_VERDICTS,
      }),
    ).rejects.toBeInstanceOf(ErasedCopyrightEmailIntakeReplay)
    await expect(
      linkCopyrightEmailIntakeToNotice({
        intakeId: intake.id,
        noticeId: foreign.noticeId,
        linkKind: 'initial',
      }),
    ).resolves.toBe(false)
    expect(await readCopyrightEmailIntakeNoticeLinks(intake.id)).toEqual([
      { copyright_notice_id: owner.noticeId, link_kind: 'initial' },
    ])
    expect(await readCopyrightIntakeRetentionState(intake.id)).toEqual(before)
    expect(await readTestCopyrightGuestEventClocks(owner.noticeId)).toEqual(clock)
  })
})
