import { lockCopyrightActionGenerationsForWrite } from './action-delivery-generation.mts'
import { beginTransaction, read } from '@data-stores/psql'
import type { TransactionQuery } from '@data-stores/psql/types'
import { decryptSecret, encryptSecret } from '@modules/token-secrets'
import assert from 'http-assert'
import sql from 'sql-template-strings'
import { v7 as uuidv7 } from 'uuid'
import type { CopyrightCorrespondenceKind, CopyrightCorrespondenceRecord } from './types.mts'
import { advanceCopyrightCorrespondenceNotices } from './correspondence-notice-write.mts'

type OutboundCompositionKind = 'deterministic_template' | 'staff' | 'agent'

type DeterministicCorrespondenceInput = {
  noticeId: string
  submissionId: string | null
  correspondenceKind: CopyrightCorrespondenceKind
  bodyText: string
}

export async function createDeterministicCopyrightCorrespondenceInTransaction(
  input: DeterministicCorrespondenceInput,
  transaction: TransactionQuery,
): Promise<CopyrightCorrespondenceRecord> {
  return (await createDeterministicCopyrightCorrespondencesInTransaction([input], transaction))[0]!
}

/** Advances the written case clocks before inserting messages; results align with `inputs`. */
export async function createDeterministicCopyrightCorrespondencesInTransaction(
  inputs: readonly DeterministicCorrespondenceInput[],
  transaction: TransactionQuery,
): Promise<CopyrightCorrespondenceRecord[]> {
  const [first, ...rest] = inputs
  if (!first) return []
  for (const input of inputs)
    assert(input.bodyText.trim().length > 0, 422, 'Copyright correspondence body is required')
  await lockCopyrightActionGenerationsForWrite(
    inputs.map(input => input.noticeId),
    transaction,
  )
  return createDeterministicCopyrightCorrespondencesWithLockedGenerations(
    [first, ...rest],
    transaction,
  )
}

/** Caller owns the case generations; the clock UPDATE locks written notices in identity order. */
export async function createDeterministicCopyrightCorrespondencesWithLockedGenerations(
  inputs: readonly [DeterministicCorrespondenceInput, ...DeterministicCorrespondenceInput[]],
  transaction: TransactionQuery,
): Promise<CopyrightCorrespondenceRecord[]> {
  for (const input of inputs)
    assert(input.bodyText.trim().length > 0, 422, 'Copyright correspondence body is required')
  const ids = inputs.map(() => uuidv7())
  const { rows } = await transaction<CopyrightCorrespondenceRecord>(
    sql`/* createDeterministicCopyrightCorrespondencesInTransaction */`.append(
      advanceCopyrightCorrespondenceNotices(inputs),
    ).append(sql`
      INSERT INTO copyright_notice_correspondence_messages (
        id, copyright_notice_id, copyright_notice_submission_id, direction, correspondence_kind,
        composition_kind, body_ciphertext, drafted_by_id
      )
      SELECT input.id, input.notice_id, input.submission_id, 'outbound', input.correspondence_kind,
        'deterministic_template', input.body_ciphertext, NULL
      FROM unnest(
        ${ids}::uuid[],
        ${inputs.map(input => input.noticeId)}::uuid[],
        ${inputs.map(input => input.submissionId)}::uuid[],
        ${inputs.map(input => input.correspondenceKind)}::copyright_notice_correspondence_kinds[],
        ${inputs.map((input, index) => encryptSecret(input.bodyText, copyrightCorrespondencePurpose(ids[index]!)))}::text[]
      ) AS input(id, notice_id, submission_id, correspondence_kind, body_ciphertext)
      JOIN advanced notice ON notice.id = input.notice_id
      WHERE input.submission_id IS NULL OR EXISTS (
          SELECT 1 FROM copyright_notice_submissions submission
          WHERE submission.id = input.submission_id AND submission.copyright_notice_id = notice.id
        )
      ORDER BY input.notice_id, input.id
      RETURNING id, copyright_notice_id, copyright_notice_submission_id, copyright_notice_email_intake_receipt_id AS copyright_notice_email_intake_id,
        direction, correspondence_kind, composition_kind, body_ciphertext, drafted_by_id,
        approved_at, approved_by_id, sent_at
    `),
  )
  const byId = new Map(rows.map(row => [row.id, row]))
  return ids.map(id => {
    const correspondence = byId.get(id)
    assert(correspondence, 404, 'Copyright notice or case submission not found')
    return correspondence
  })
}

export async function getCopyrightEmailCorrespondence(intentId: string): Promise<{
  intent: import('./delivery-types.mts').CopyrightDeliveryIntentRecord
  bodyText: string
}> {
  const { rows } = await read<{
    id: string
    lease_token: string | null
    copyright_notice_id: string
    copyright_notice_submission_id: string | null
    copyright_notice_correspondence_message_id: string
    recipient_user_id: string | null
    recipient_role: 'claimant' | 'poster' | 'informed_owner' | 'correspondent'
    delivery_kind: import('./delivery-types.mts').CopyrightDeliveryIntentRecord['delivery_kind']
    target_path: string | null
    channel: 'email'
    state: import('./delivery-types.mts').CopyrightDeliveryIntentRecord['state']
    amazon_ses_message_id: string | null
    attempt_count: number
    body_ciphertext: string
  }>(sql`/* getCopyrightEmailCorrespondence */
      SELECT intent.id, intent.lease_token, intent.copyright_notice_id, intent.copyright_notice_submission_id,
        intent.copyright_notice_correspondence_message_id, intent.recipient_user_id,
        intent.recipient_role, intent.delivery_kind, intent.target_path, intent.channel, intent.state, intent.amazon_ses_message_id,
        intent.attempt_count,
        correspondence.body_ciphertext
      FROM copyright_notice_delivery_work_items intent
      JOIN copyright_notice_correspondence_messages correspondence
        ON correspondence.id = intent.copyright_notice_correspondence_message_id
      WHERE intent.id = ${intentId} AND intent.channel = 'email'
    `)
  const row = rows[0]
  if (!row) throw new Error('Copyright email delivery intent has no correspondence')
  return {
    intent: row,
    bodyText: decryptSecret(
      row.body_ciphertext,
      copyrightCorrespondencePurpose(row.copyright_notice_correspondence_message_id),
    ),
  }
}

export function copyrightCorrespondencePurpose(correspondenceId: string): string {
  return `copyright-correspondence:${correspondenceId}`
}

/** Pass `transaction` to create the message with the caller's other writes; the caller commits. */
export async function createOutboundCopyrightCorrespondence(
  input: {
    id?: string
    noticeId: string
    submissionId: string | null
    correspondenceKind: CopyrightCorrespondenceKind
    compositionKind: OutboundCompositionKind
    bodyCiphertext: string
    draftedById: string | null
  },
  transaction?: TransactionQuery,
): Promise<CopyrightCorrespondenceRecord> {
  if (transaction) return insertOutboundCopyrightCorrespondence(input, transaction)
  await using owned = await beginTransaction()
  const correspondence = await insertOutboundCopyrightCorrespondence(input, owned)
  await owned.commit()
  return correspondence
}

async function insertOutboundCopyrightCorrespondence(
  input: Parameters<typeof createOutboundCopyrightCorrespondence>[0],
  transaction: TransactionQuery,
): Promise<CopyrightCorrespondenceRecord> {
  await lockCopyrightActionGenerationsForWrite([input.noticeId], transaction)
  const id = input.id ?? uuidv7()
  const { rows } = await transaction<CopyrightCorrespondenceRecord>(
    sql`/* createOutboundCopyrightCorrespondence */`.append(
      advanceCopyrightCorrespondenceNotices([input]),
    ).append(sql`
    INSERT INTO copyright_notice_correspondence_messages (
      id, copyright_notice_id, copyright_notice_submission_id, direction, correspondence_kind,
      composition_kind, body_ciphertext, drafted_by_id
    )
    SELECT
      ${id}, ${input.noticeId}, ${input.submissionId}, 'outbound', ${input.correspondenceKind},
      ${input.compositionKind}, ${input.bodyCiphertext}, ${input.draftedById}
    FROM advanced notice
    WHERE notice.id = ${input.noticeId}
      AND (
        ${input.submissionId}::uuid IS NULL
        OR EXISTS (
          SELECT 1 FROM copyright_notice_submissions submission
          WHERE submission.id = ${input.submissionId}
            AND submission.copyright_notice_id = notice.id
        )
      )
    RETURNING id, copyright_notice_id, copyright_notice_submission_id, copyright_notice_email_intake_receipt_id AS copyright_notice_email_intake_id,
      direction, correspondence_kind,
      composition_kind, body_ciphertext, drafted_by_id, approved_at, approved_by_id, sent_at
  `),
  )
  const correspondence = rows[0]
  assert(correspondence, 404, 'Copyright notice or case submission not found')
  await transaction(sql`/* createOutboundCopyrightCorrespondence:event */
    INSERT INTO copyright_notice_lifecycle_changes (copyright_notice_id, change_type, copyright_notice_correspondence_id)
    VALUES (${input.noticeId}, 'outbound_correspondence_created', ${correspondence.id})
  `)
  return correspondence
}
