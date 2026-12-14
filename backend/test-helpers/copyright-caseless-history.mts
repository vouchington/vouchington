import { read, write } from '@data-stores/psql'
import sql from 'sql-template-strings'
import { v7 as uuidv7 } from 'uuid'

const oldAt = new Date('1980-01-01T00:00:00.000Z')

export async function seedExpiredRepeatReview(
  userId: string,
  reviewerId: string,
  reference: 'none' | 'current' | 'audit',
  outcomeAt: Date,
): Promise<string> {
  const id = uuidv7({ msecs: outcomeAt.getTime() })
  await write(sql`/* seedExpiredRepeatReview */
    INSERT INTO copyright_repeat_infringer_reviews
      (id, account_user_id, opened_at, outcome, outcome_at, outcome_by_id, rationale_ciphertext)
    VALUES (${id}, ${userId}, ${outcomeAt}, 'no_action', ${outcomeAt}, ${reviewerId}, 'v1:legal-rationale')`)
  if (reference === 'current')
    await write(sql`/* publishExpiredRepeatReview */
      INSERT INTO copyright_repeat_infringer_account_states
        (account_user_id, current_decided_review_identity_id, current_outcome, current_outcome_at,
          current_outcome_by_id, current_outcome_rationale_ciphertext)
      VALUES (${userId}, ${id}, 'no_action', ${outcomeAt}, ${reviewerId}, 'v1:legal-rationale')`)
  if (reference === 'audit')
    await write(sql`/* auditExpiredRepeatReview */
      INSERT INTO copyright_decision_rationales
        (copyright_repeat_infringer_review_id, recorded_by_id, tool_name, rationale_ciphertext)
      VALUES (${id}, ${reviewerId}, 'record_copyright_repeat_infringer_review_outcome', 'v1:attempt')`)
  return id
}

export async function readRetainedRepeatReviewRationales(ids: string[]): Promise<string[]> {
  const { rows } = await read<{ id: string }>(sql`/* readRetainedRepeatReviewRationales */
    SELECT id FROM copyright_repeat_infringer_reviews
    WHERE id = ANY(${ids}::uuid[]) AND rationale_ciphertext = 'v1:legal-rationale'
    ORDER BY id`)
  return rows.map(row => row.id)
}

export async function seedStandaloneCopyrightEmailReview(intakeId: string, reviewerId: string) {
  const { rows } = await write<{ id: string }>(sql`/* seedStandaloneCopyrightEmailReview */
    INSERT INTO copyright_notice_email_intake_reviews
      (copyright_notice_email_intake_id, reviewed_at, reviewed_by_id, decision, rationale_ciphertext)
    VALUES (${intakeId}, ${oldAt}, ${reviewerId}, 'rejected', 'v1:legal-rationale') RETURNING id`)
  return rows[0]!.id
}

export async function readStandaloneCopyrightEmailReview(id: string): Promise<boolean> {
  const { rows } = await read(sql`/* readStandaloneCopyrightEmailReview */
    SELECT 1 FROM copyright_notice_email_intake_reviews WHERE id = ${id}`)
  return rows.length > 0
}

export async function seedExpiredCaselessCopyrightReplay(
  intentId: string,
  reviewerId: string,
  replayAt: Date,
) {
  const id = uuidv7({ msecs: replayAt.getTime() })
  await write(sql`/* seedExpiredCaselessCopyrightReplay */
    INSERT INTO copyright_notice_lifecycle_changes
      (id, change_type, changed_by_id, copyright_notice_delivery_work_item_id)
    VALUES (${id}, 'delivery_intent_replayed', ${reviewerId}, ${intentId})`)
  return id
}

export async function readCaselessCopyrightReplay(id: string): Promise<boolean> {
  const { rows } = await read(sql`/* readCaselessCopyrightReplay */
    SELECT 1 FROM copyright_notice_lifecycle_changes WHERE id = ${id}`)
  return rows.length > 0
}
