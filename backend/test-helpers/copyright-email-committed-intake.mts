import { randomUUID } from 'node:crypto'
import { beginTransaction } from '@data-stores/psql'
import { encryptSecret } from '@modules/token-secrets'
import sql from 'sql-template-strings'
import { maintainCopyrightEmailThreadLinkActivity } from '../services/copyright-notices/email-thread-link-activity.mts'
import { readBoundedCopyrightEmailAncestorSourceIds } from '../services/copyright-notices/email-thread-ancestor-graph.mts'
import { getCopyrightEmailThreadGraphMaxRows } from '../services/copyright-notices/config.mts'
import { admitCopyrightEmailIntake } from '../services/copyright-notices/email-promotion-admission.mts'
import { recordEmailPromotion } from '../services/copyright-notices/email-promotion-record.mts'
import { readCopyrightEmailThreadGraph } from '../services/copyright-notices/email-thread-graph.mts'
import type { PrivateUser } from '../services/users/types.mts'
import {
  copyrightEmailIntakePurpose,
  type CopyrightEmailIntake,
} from '../services/copyright-notices/email-intakes.mts'
import {
  buildCopyrightEmailThreadReferenceRows,
  encryptCopyrightEmailReplyHeaders,
} from '../services/copyright-notices/email-thread-references.mts'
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
  const payload = JSON.stringify(
    buildCopyrightEmailThreadReferenceRows({ messageId, inReplyTo, references: replyReferences }),
  )
  await using transaction = await beginTransaction()
  await transaction(sql`/* seedCommittedCopyrightEmailParse */
    INSERT INTO copyright_notice_email_intake_parses (
      copyright_notice_email_intake_id, status, sender_email_ciphertext,
      subject_ciphertext, body_ciphertext, message_id_ciphertext, reply_references_ciphertext
    ) VALUES (
      ${intake.id}, 'succeeded', ${encryptSecret(fromEmail, purpose)},
      ${encryptSecret(subject, purpose)},
      ${encryptSecret(bodyText, purpose)},
      ${encryptSecret(messageId, purpose)},
      ${encryptCopyrightEmailReplyHeaders({ inReplyTo, references: replyReferences }, purpose)}
    )`)
  await transaction(sql`/* seedCommittedCopyrightEmailTokens */
    INSERT INTO copyright_notice_email_thread_tokens (lookup_digest)
    SELECT DISTINCT reference.lookup_digest
    FROM jsonb_to_recordset(${payload}::jsonb) AS reference(lookup_digest text)
    ORDER BY reference.lookup_digest ON CONFLICT (lookup_digest) DO NOTHING`)
  await transaction(sql`/* seedCommittedCopyrightEmailReferences */
    INSERT INTO copyright_notice_email_thread_references (
      copyright_notice_email_intake_id, token_id, reference_kind
    ) SELECT ${intake.id}::uuid, token.id, reference.reference_kind
      FROM jsonb_to_recordset(${payload}::jsonb) AS reference(
        lookup_digest text, reference_kind copyright_notice_email_thread_reference_kinds
      ) JOIN copyright_notice_email_thread_tokens token
        ON token.lookup_digest = reference.lookup_digest`)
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
  const graph = await readCopyrightEmailThreadGraph(
    transaction,
    root.id,
    await getCopyrightEmailThreadGraphMaxRows(),
  )
  await recordEmailPromotion(
    transaction,
    root,
    noticeId,
    input,
    copyrightEmailIntakePurpose(root.amazon_ses_message_id),
    graph,
    false,
  )
  await transaction.commit()
  return { intakeId: root.id }
}

/** The root was approved and its waiting reply linked before the intermediate writer arrives. */
export async function createCommittedWaitingCopyrightEmailThread(reviewedById: string) {
  const { rootMessageId, rootIntakeId, noticeId } =
    await createCommittedCopyrightEmailRoot(reviewedById)
  const intermediateMessageId = `<${randomUUID()}@example.test>`
  const reply = await createCommittedCopyrightEmailIntake({
    inReplyTo: [intermediateMessageId],
    replyReferences: [rootMessageId],
  })
  await using transaction = await beginTransaction()
  await transaction(sql`/* seedCommittedCopyrightEmailWaitingLink */
    INSERT INTO copyright_notice_email_intake_notice_links (
      copyright_notice_email_intake_receipt_id, copyright_notice_id, link_kind, correspondence_action
    ) VALUES (${reply.id}, ${noticeId}, 'thread', 'pending')`)
  await transaction(sql`/* seedCommittedCopyrightEmailWaitingEdge */
    INSERT INTO copyright_notice_email_message_ancestors (
      reply_message_intake_receipt_id, ancestor_message_intake_receipt_id,
       reply_live_intake_id, ancestor_live_intake_id, reference_kind
    ) VALUES (${reply.id}, ${rootIntakeId}, ${reply.id}, ${rootIntakeId}, 'references')`)
  const authorizingAncestorIntakeIds = await readBoundedCopyrightEmailAncestorSourceIds(
    transaction,
    [reply.id],
    await getCopyrightEmailThreadGraphMaxRows(),
  )
  if (!authorizingAncestorIntakeIds)
    throw new Error('Committed waiting thread exceeds the thread ancestry bound')
  await maintainCopyrightEmailThreadLinkActivity(transaction, {
    noticeId,
    intakeId: reply.id,
    authorizingAncestorIntakeIds,
  })
  await transaction.commit()
  return {
    rootMessageId,
    intermediateMessageId,
    rootIntakeId,
    replyIntakeId: reply.id,
    noticeId,
  }
}
