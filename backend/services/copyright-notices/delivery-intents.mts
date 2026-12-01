import { getCopyrightNoticesWorkLimit, getCopyrightSweepLimits } from './work-limits.mts'
import { beginTransaction, createAsyncGeneratorFromCursor, write } from '@data-stores/psql'
import type { TransactionQuery } from '@data-stores/psql/types'
import { decryptSecret, encryptSecret } from '@modules/token-secrets'
import assert from 'http-assert'
import {
  createCopyrightDeliveryIntents,
  insertCopyrightDeliveryRecipients,
} from './delivery-intent-batch.mts'
import sql from 'sql-template-strings'
import { COPYRIGHT_DELIVERY_CLAIM_HAS_LIVE_SOURCE } from './delivery-live-source.mts'
import type {
  CopyrightDeliveryIntentInput,
  CopyrightDeliveryIntentRecord,
  CopyrightDeliveryRecipientRecord,
} from './delivery-types.mts'
export type {
  CopyrightDeliveryIntentRecord,
  CopyrightDeliveryRecipientRecord,
} from './delivery-types.mts'

export type ClaimedCopyrightDeliveryIntent = CopyrightDeliveryIntentRecord & {
  lease_token: string
  copyright_notice_email_intake_receipt_id: string | null
  body_ciphertext: string | null
}

export async function createCopyrightDeliveryIntent(
  input: CopyrightDeliveryIntentInput,
  transaction?: TransactionQuery,
): Promise<CopyrightDeliveryIntentRecord> {
  if (transaction) return (await createCopyrightDeliveryIntents([input], transaction))[0]!
  await using owned = await beginTransaction()
  const intent = (await createCopyrightDeliveryIntents([input], owned))[0]!
  await owned.commit()
  return intent
}

export async function claimCopyrightDeliveryIntent(
  intentId: string,
): Promise<ClaimedCopyrightDeliveryIntent | null> {
  const leaseMinutes = getCopyrightNoticesWorkLimit('delivery_lease_minutes')
  const { rows } = await write<ClaimedCopyrightDeliveryIntent>(
    `/* claimCopyrightDeliveryIntent */
    WITH exhausted AS (
      UPDATE copyright_notice_delivery_work_items
      SET leased_at = NULL, failed_at = CURRENT_TIMESTAMP, available_at = clock_timestamp()
      WHERE id = $1
        AND state = 'claimed'
        AND lease_expires_at <= clock_timestamp()
        AND attempt_count >= 5
        AND ${COPYRIGHT_DELIVERY_CLAIM_HAS_LIVE_SOURCE}
    )
    UPDATE copyright_notice_delivery_work_items
    SET lease_token = uuidv7(), leased_at = clock_timestamp(),
      lease_expires_at = clock_timestamp() + $2 * INTERVAL '1 minute',
      delivery_attempted_at = CURRENT_TIMESTAMP, available_at = clock_timestamp(),
      attempt_count = attempt_count + 1, failure_ciphertext = NULL
    WHERE id = $1
      AND attempt_count < 5
      AND ((state = 'pending' AND available_at <= CURRENT_TIMESTAMP)
        OR (state = 'claimed' AND lease_expires_at <= clock_timestamp()))
      AND ${COPYRIGHT_DELIVERY_CLAIM_HAS_LIVE_SOURCE}
    RETURNING id, lease_token, copyright_notice_id, copyright_notice_email_intake_receipt_id,
      copyright_notice_submission_id, copyright_notice_correspondence_message_id, recipient_user_id,
      recipient_role, delivery_kind, target_path, channel, state, amazon_ses_message_id, attempt_count, body_ciphertext
    `,
    [intentId, leaseMinutes],
  )
  return rows[0] ?? null
}

export async function markCopyrightDeliveryIntentSent(input: {
  leaseToken: string
  intentId: string
  sesMessageId?: string
}): Promise<boolean> {
  const { rows } = await write(sql`/* markCopyrightDeliveryIntentSent */
    UPDATE copyright_notice_delivery_work_items
    SET sent_at = CURRENT_TIMESTAMP,
      amazon_ses_message_id = ${input.sesMessageId ?? null}
    WHERE id = ${input.intentId} AND state = 'claimed' AND lease_token = ${input.leaseToken} AND lease_expires_at > clock_timestamp()
    RETURNING id
  `)
  return rows.length === 1
}

export async function markCopyrightDeliveryIntentEmailSent(input: {
  leaseToken: string
  intentId: string
  correspondenceId: string
  sesMessageId: string
}): Promise<boolean> {
  await using transaction = await beginTransaction()
  const { rows } = await transaction(sql`/* markCopyrightDeliveryIntentEmailSent:intent */
    UPDATE copyright_notice_delivery_work_items
    SET sent_at = CURRENT_TIMESTAMP,
      amazon_ses_message_id = ${input.sesMessageId}
    WHERE id = ${input.intentId} AND state = 'claimed' AND lease_token = ${input.leaseToken} AND lease_expires_at > clock_timestamp() AND channel = 'email'
      AND copyright_notice_correspondence_message_id = ${input.correspondenceId}
    RETURNING id
  `)
  if (!rows[0]) return false
  const { rowCount } =
    await transaction(sql`/* markCopyrightDeliveryIntentEmailSent:correspondence */
    UPDATE copyright_notice_correspondence_messages
    SET sent_at = COALESCE(sent_at, CURRENT_TIMESTAMP)
    WHERE id = ${input.correspondenceId} AND direction = 'outbound'
  `)
  assert(rowCount === 1, 409, 'Copyright correspondence was not found')
  await transaction.commit()
  return true
}

export async function markCopyrightDeliveryIntentFailed(input: {
  leaseToken: string
  intentId: string
  error: string
}): Promise<boolean> {
  const boundedError = input.error.slice(0, 10_000)
  const { rows } = await write(sql`/* markCopyrightDeliveryIntentFailed */
    UPDATE copyright_notice_delivery_work_items
    SET
      leased_at = NULL,
      failed_at = CASE WHEN attempt_count >= 5 THEN CURRENT_TIMESTAMP ELSE NULL END,
      available_at = CASE WHEN attempt_count >= 5 THEN clock_timestamp()
        ELSE clock_timestamp() + make_interval(mins => (2 ^ (attempt_count - 1))::integer) END,
      failure_ciphertext = ${encryptSecret(boundedError, `copyright-delivery:${input.intentId}`)}
    WHERE id = ${input.intentId} AND state = 'claimed' AND lease_token = ${input.leaseToken} AND lease_expires_at > clock_timestamp()
    RETURNING id
  `)
  return rows.length === 1
}

export async function markCopyrightDeliveryIntentBouncedBySesMessageId(input: {
  sesMessageId: string
  recipientEmails: string[]
}): Promise<number> {
  const bouncedRecipients = new Set(input.recipientEmails.map(normalizeEmailAddress))
  const intentIds: string[] = []
  for await (const row of createAsyncGeneratorFromCursor<
    CopyrightDeliveryRecipientRecord & { intent_id: string }
  >(
    sql`/* markCopyrightDeliveryIntentBouncedBySesMessageId:recipients */
      SELECT intent.id AS intent_id, recipient.copyright_notice_delivery_work_item_id, recipient.email_ciphertext
      FROM copyright_notice_delivery_work_items intent
      JOIN copyright_notice_delivery_recipients recipient
        ON recipient.copyright_notice_delivery_work_item_id = intent.id
      WHERE intent.amazon_ses_message_id = ${input.sesMessageId} AND intent.state = 'sent'
      ORDER BY intent.id ASC`,
    { batchSize: getCopyrightSweepLimits().batchSize, readOnly: false },
  )) {
    const recipient = decryptSecret(
      row.email_ciphertext,
      `copyright-delivery-recipient:${row.copyright_notice_delivery_work_item_id}`,
    )
    if (bouncedRecipients.has(normalizeEmailAddress(recipient))) intentIds.push(row.intent_id)
  }
  if (intentIds.length === 0) return 0
  const { rowCount } = await write(sql`/* markCopyrightDeliveryIntentBouncedBySesMessageId:update */
    UPDATE copyright_notice_delivery_work_items
    SET bounced_at = CURRENT_TIMESTAMP
    WHERE id = ANY(${intentIds}::uuid[]) AND state = 'sent'
  `)
  return rowCount ?? 0
}

export async function insertCopyrightDeliveryRecipient(
  recipientEmail: string | undefined,
  intentId: string,
  transaction: TransactionQuery,
): Promise<void> {
  if (!recipientEmail) return
  await insertCopyrightDeliveryRecipients([{ recipientEmail, intentId }], transaction)
}

export async function getCopyrightDeliveryRecipient(
  intentId: string,
): Promise<CopyrightDeliveryRecipientRecord | null> {
  const { rows } =
    await write<CopyrightDeliveryRecipientRecord>(sql`/* getCopyrightDeliveryRecipient */
    SELECT copyright_notice_delivery_work_item_id, email_ciphertext
    FROM copyright_notice_delivery_recipients
    WHERE copyright_notice_delivery_work_item_id = ${intentId}
  `)
  return rows[0] ?? null
}

export async function recordCopyrightDeliveryRecipient(input: {
  intentId: string
  recipientEmail: string
}): Promise<void> {
  await using transaction = await beginTransaction()
  await insertCopyrightDeliveryRecipient(input.recipientEmail, input.intentId, transaction)
  await transaction.commit()
}

function normalizeEmailAddress(email: string): string {
  return email.trim().toLowerCase()
}
