import { upsertMediaTypes } from '../../../services/urls/media-types.mts'
import { v7 as uuidv7 } from 'uuid'
import { write, type TransactionQuery } from '@data-stores/psql'
import sql from 'sql-template-strings'
import { encryptSecret } from '@modules/token-secrets'

/** Case-scoped encrypted rationale for the copyright erasure contract fixtures. */
export async function insertTestCopyrightDecisionRationaleForCase(
  noticeId: string,
  recordedById: string,
  recordedAt: Date = new Date(),
): Promise<string> {
  const id = uuidv7({ msecs: recordedAt.getTime() })
  await write(
    `/* insertTestCopyrightDecisionRationaleForCase */
     INSERT INTO copyright_decision_rationales
       (id, copyright_notice_id, recorded_by_id, tool_name, rationale_ciphertext)
     VALUES ($1, $2, $3, 'replay_copyright_intent', $4)`,
    [
      id,
      noticeId,
      recordedById,
      encryptSecret('Retention fixture rationale', `copyright-decision-rationale:${id}`),
    ],
  )
  return id
}

/** Intake-owned encrypted rationale, kept for an email intake that was linked to a case. */
export async function insertTestCopyrightDecisionRationaleForIntake(
  intakeReceiptId: string,
  recordedById: string,
): Promise<string> {
  const id = uuidv7()
  await write(
    `/* insertTestCopyrightDecisionRationaleForIntake */
     INSERT INTO copyright_decision_rationales
       (id, copyright_notice_email_intake_id, recorded_by_id, tool_name, rationale_ciphertext)
     VALUES ($1, $2, $3, 'replay_copyright_intent', $4)`,
    [
      id,
      intakeReceiptId,
      recordedById,
      encryptSecret('Retention fixture rationale', `copyright-decision-rationale:${id}`),
    ],
  )
  return id
}

export async function seedTestLinkedCopyrightRationaleIntake(
  query: TransactionQuery,
  { noticeId, actorId, oldAt }: { noticeId: string; actorId: string; oldAt: Date },
): Promise<string> {
  const intakeId = uuidv7()
  const storageKey = `rationale-retention/${intakeId}`
  const rawMediaTypeId = await upsertMediaTypes('message/rfc822', { query })
  await query(sql`/* rationaleRetentionLinkedIntake */
    WITH storage AS (
      INSERT INTO copyright_notice_storage_objects (storage_key)
      VALUES (${storageKey}) RETURNING id
    )
    INSERT INTO copyright_notice_email_intakes
      (id, amazon_ses_message_id, received_at, raw_storage_object_id,
       raw_sha256, raw_storage_key_sha256, raw_media_type_id, raw_byte_size,
       spf_verdict, dkim_verdict, dmarc_verdict, spam_verdict, virus_verdict,
       copyright_notice_id, link_kind, review_decision, reviewed_at, reviewed_by_id,
       review_rationale_ciphertext)
    SELECT ${intakeId}, ${intakeId}, ${oldAt}, id, sha256('fixture'::bytea),
      sha256(convert_to(${storageKey}, 'UTF8')), ${rawMediaTypeId},
      1, 'pass', 'pass', 'pass', 'pass', 'pass', ${noticeId}, 'initial',
      'approved', ${oldAt}, ${actorId}, 'v1:fixture'
    FROM storage`)
  return intakeId
}

export async function seedTestCopyrightRationaleAttempt(
  query: TransactionQuery,
  actorId: string,
  oldAt: Date,
  owner: { noticeId?: string; reviewId?: string; accountId?: string; intakeId?: string },
): Promise<string> {
  const id = uuidv7({ msecs: oldAt.getTime() })
  await query(sql`/* rationaleRetentionAttempt */
    INSERT INTO copyright_decision_rationales
      (id, copyright_notice_id, copyright_repeat_infringer_review_id,
       account_user_id, copyright_notice_email_intake_id, recorded_by_id, tool_name, rationale_ciphertext)
    VALUES (${id}, ${owner.noticeId ?? null}, ${owner.reviewId ?? null},
      ${owner.accountId ?? null}, ${owner.intakeId ?? null}, ${actorId}, 'replay_copyright_intent',
      ${encryptSecret('old attempted rationale', `copyright-decision-rationale:${id}`)})`)
  return id
}
