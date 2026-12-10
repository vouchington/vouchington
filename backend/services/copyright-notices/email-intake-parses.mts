import { beginTransaction, write } from '@data-stores/psql'
import { isCopyrightIntakeEnabled } from './activation.mts'
import { createCopyrightEmailIntakeResponseInTransaction } from './email-intake-reply.mts'
import {
  isAuthenticatedCopyrightEmail,
  type CopyrightEmailSesVerdicts,
} from './email-ses-verdicts.mts'
import { encryptSecret } from '@modules/token-secrets'
import sql from 'sql-template-strings'
import { COPYRIGHT_ERASED_KEY_PREFIX } from './email-erased-key.mts'
import {
  copyrightEmailIntakePurpose,
  ErasedCopyrightEmailIntakeReplay,
  type CopyrightEmailIntake,
  type CopyrightEmailIntakeForAgent,
} from './email-intakes.mts'
import { matchCopyrightEmailReply, type CopyrightEmailThreadMatch } from './email-threading.mts'
import {
  validateCopyrightEmailParseInput,
  isHumanCopyrightEmail,
  type CopyrightEmailParseInput,
} from './email-intake-parse-input.mts'
import {
  copyrightEmailReplyHeaders,
  decryptCopyrightEmailReplyHeaders,
  encryptCopyrightEmailReplyHeaders,
} from './email-thread-references.mts'
import {
  decryptAgentIntake,
  encryptAttachmentMetadata,
  type AttachmentCiphertexts,
  type ParseCiphertexts,
} from './email-intake-agent.mts'
export type { CopyrightEmailParseInput } from './email-intake-parse-input.mts'

export async function recordCopyrightEmailParse(
  intake: CopyrightEmailIntake,
  input: CopyrightEmailParseInput,
): Promise<CopyrightEmailThreadMatch | null> {
  validateCopyrightEmailParseInput(input)
  const purpose = copyrightEmailIntakePurpose(intake.amazon_ses_message_id)
  await using transaction = await beginTransaction()
  const { rowCount } = await transaction(sql`/* recordCopyrightEmailParse */
    UPDATE copyright_notice_email_intakes
    SET parse_status = ${input.status},
      parsed_at = clock_timestamp(),
      sender_email_ciphertext = ${input.status === 'succeeded' ? encryptSecret(input.fromEmail, purpose) : null},
      sender_name_ciphertext = ${input.status === 'succeeded' && input.fromName ? encryptSecret(input.fromName, purpose) : null},
      subject_ciphertext = ${input.status === 'succeeded' ? encryptSecret(input.subject, purpose) : null},
      body_ciphertext = ${input.status === 'succeeded' ? encryptSecret(input.bodyText, purpose) : null},
      message_id_ciphertext = ${input.status === 'succeeded' && input.messageId ? encryptSecret(input.messageId, purpose) : null},
      reply_references_ciphertext = ${input.status === 'succeeded' ? encryptCopyrightEmailReplyHeaders(copyrightEmailReplyHeaders(input), purpose) : null},
      error_ciphertext = ${input.status === 'failed' ? encryptSecret(input.error, purpose) : null},
      attachments = ${input.status === 'succeeded' ? encryptAttachmentMetadata(input.attachments, purpose) : null}::jsonb
    WHERE id = ${intake.id} AND raw_storage_object_id IS NOT NULL AND parse_status IS NULL
      AND erased_at IS NULL AND review_decision IS NULL
  `)
  const retainedThread = !rowCount
    ? (
        await transaction<{
          status: 'succeeded' | 'failed'
          reply_references_ciphertext: string | null
        }>(sql`/* recordCopyrightEmailParse:retainedThread */
          SELECT intake.parse_status AS status, intake.reply_references_ciphertext
          FROM copyright_notice_email_intakes intake
          WHERE intake.id = ${intake.id} AND intake.erased_at IS NULL AND intake.raw_storage_object_id IS NOT NULL
        `)
      ).rows[0]
    : null
  if (!rowCount && !retainedThread) throw new ErasedCopyrightEmailIntakeReplay()
  if (
    rowCount &&
    input.status === 'succeeded' &&
    isHumanCopyrightEmail(input) &&
    copyrightEmailReplyHeaders(input).inReplyTo.length === 0 &&
    copyrightEmailReplyHeaders(input).references.length === 0 &&
    isCopyrightIntakeEnabled()
  ) {
    const { rows: verdicts } =
      await transaction<CopyrightEmailSesVerdicts>(sql`/* recordCopyrightEmailParse:receiptEligibility */
      SELECT spf_verdict AS spf, dkim_verdict AS dkim, dmarc_verdict AS dmarc, spam_verdict AS spam, virus_verdict AS virus
      FROM copyright_notice_email_intakes WHERE id = ${intake.id}
        AND review_decision IS NULL AND erased_at IS NULL
    `)
    if (verdicts[0] && isAuthenticatedCopyrightEmail(verdicts[0]))
      await createCopyrightEmailIntakeResponseInTransaction(
        {
          intakeId: intake.id,
          recipientEmail: input.fromEmail,
          responseKind: 'received',
          responseMessage: null,
        },
        transaction,
      )
  }
  await transaction.commit()
  if (!rowCount && retainedThread?.status !== 'succeeded') return null
  if (rowCount && input.status !== 'succeeded') return null
  const headers = retainedThread
    ? decryptCopyrightEmailReplyHeaders(retainedThread.reply_references_ciphertext, purpose)
    : input.status === 'succeeded'
      ? copyrightEmailReplyHeaders(input)
      : null
  if (!headers) return null
  return await matchCopyrightEmailReply(intake.id, headers)
}
export async function getCopyrightEmailIntakeForAgent(
  intakeId: string,
): Promise<CopyrightEmailIntakeForAgent | null> {
  const { rows } = await write<
    CopyrightEmailIntake &
      ParseCiphertexts & {
        attachments: AttachmentCiphertexts[]
      }
  >(sql`/* getCopyrightEmailIntakeForAgent */
    SELECT intake.id, intake.amazon_ses_message_id, intake.received_at,
      COALESCE(object.storage_key, ${COPYRIGHT_ERASED_KEY_PREFIX} || intake.id::text) AS raw_storage_key,
      intake.raw_storage_object_id, intake.raw_sha256, intake.raw_media_type_id,
      (SELECT mime_type FROM media_types WHERE id = intake.raw_media_type_id) AS raw_mime_type, intake.raw_byte_size,
      intake.sender_email_ciphertext, intake.sender_name_ciphertext,
      intake.subject_ciphertext, intake.body_ciphertext, intake.attachments
    FROM copyright_notice_email_intakes intake
    LEFT JOIN copyright_notice_storage_objects object ON object.id = intake.raw_storage_object_id
    WHERE intake.id = ${intakeId} AND intake.raw_storage_object_id IS NOT NULL
      AND intake.parse_status = 'succeeded' AND intake.erased_at IS NULL`)
  const intake = rows[0]
  return intake ? decryptAgentIntake(intake, intake.attachments) : null
}
