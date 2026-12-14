import { randomUUID } from 'node:crypto'
import { beginTransaction } from '@data-stores/psql'
import { encryptSecret } from '@modules/token-secrets'
import sql from 'sql-template-strings'
import { admitCopyrightEmailIntake } from '../services/copyright-notices/email-promotion-admission.mts'
import { recordEmailPromotion } from '../services/copyright-notices/email-promotion-record.mts'
import type { PrivateUser } from '../services/users/types.mts'
import {
  copyrightEmailIntakePurpose,
  type CopyrightEmailIntake,
} from '../services/copyright-notices/email-intakes.mts'
import { encryptCopyrightEmailReplyHeaders } from '../services/copyright-notices/email-thread-references.mts'
import { createUnparsedCopyrightEmailIntake } from './copyright-email-intake-fixtures.mts'
import { copyrightEmailPromotionInput } from './services/copyright-notices/email-thread-cases.mts'

/** Commit owned parse and reference facts before exercising a later writer. */
export async function createCommittedCopyrightEmailIntake({
  messageId = `<${randomUUID()}@example.test>`,
  inReplyTo = [],
  replyReferences = [],
  fromEmail = `claimant-${randomUUID()}@example.test`,
  subject = 'Copyright complaint',
  bodyText = 'This is a copyright complaint.',
}: {
  messageId?: string
  inReplyTo?: string[]
  replyReferences?: string[]
  fromEmail?: string
  subject?: string
  bodyText?: string
} = {}) {
  const intake = await createUnparsedCopyrightEmailIntake()
  const purpose = copyrightEmailIntakePurpose(intake.amazon_ses_message_id)
  await using transaction = await beginTransaction()
  await transaction(sql`/* seedCommittedCopyrightEmailParse */
    UPDATE copyright_notice_email_intakes SET
      parse_status = 'succeeded', parsed_at = CURRENT_TIMESTAMP,
      sender_email_ciphertext = ${encryptSecret(fromEmail, purpose)},
      subject_ciphertext = ${encryptSecret(subject, purpose)},
      body_ciphertext = ${encryptSecret(bodyText, purpose)},
      message_id_ciphertext = ${encryptSecret(messageId, purpose)},
      reply_references_ciphertext = ${encryptCopyrightEmailReplyHeaders({ inReplyTo, references: replyReferences }, purpose)},
      attachments = '[]'::jsonb
    WHERE id = ${intake.id}`)
  await transaction.commit()
  return intake
}

/** Commit the approved root without exercising an unrelated SERIALIZABLE promotion. */
export async function createCommittedCopyrightEmailRoot(
  reviewedById: string,
  rootMessageId = `<${randomUUID()}@example.test>`,
) {
  const root = await createCommittedCopyrightEmailIntake({ messageId: rootMessageId })
  const { noticeId, submissionId } = await approveCommittedCopyrightEmailRoot(root, reviewedById)
  return { rootMessageId, rootIntakeId: root.id, noticeId, submissionId }
}

// The production writers read only the reviewer's id.
const reviewer = (id: string) => ({ id }) as PrivateUser

/** Approve an owned parse fixture through the production admission, without assessment or enforcement. */
export async function approveCommittedCopyrightEmailRoot(
  root: CopyrightEmailIntake,
  reviewedById: string,
) {
  const input = await copyrightEmailPromotionInput(reviewer(reviewedById), root.id)
  const { noticeId, submissionId } = await admitCopyrightEmailIntake(input)
  return { noticeId, submissionId }
}

/** Attach an approved initial email intake to an existing notice without creating an assessment. */
export async function attachApprovedCopyrightEmailRootToNotice(
  noticeId: string,
  reviewedById: string,
): Promise<{ intakeId: string }> {
  const root = await createCommittedCopyrightEmailIntake()
  const input = await copyrightEmailPromotionInput(reviewer(reviewedById), root.id)
  await using transaction = await beginTransaction()
  await recordEmailPromotion(
    transaction,
    root,
    noticeId,
    input,
    copyrightEmailIntakePurpose(root.amazon_ses_message_id),
  )
  await transaction.commit()
  return { intakeId: root.id }
}
