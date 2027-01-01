import { beginTransaction, write, type TransactionQuery } from '@data-stores/psql'
import { createCodedError } from '@vouchington/sentry'
import { IDEMPOTENCY_KEY_REUSED } from '@modules/on-error/error-codes'
import sql from 'sql-template-strings'
import createHttpError from 'http-errors'
import type { ContentProvenance } from '@voucha/types/entities/content-provenance'
import type { DirectMessage } from './types.mts'

export type NewConversationMessage = {
  currentUserId: string
  provenance: ContentProvenance
  conversationId: string
  bodyText: string
  /** The client's key for this send. A retry with the same key stores nothing new. */
  idempotencyKey: string | null
  expectedRecipientIds?: string[]
}

export type StoredConversationMessage = { message: DirectMessage; isReplay: boolean }

/** Returns undefined when the sender is not an active participant. */
export async function insertConversationMessage(
  input: NewConversationMessage,
  query?: TransactionQuery,
): Promise<StoredConversationMessage | undefined> {
  const { currentUserId, provenance, conversationId, bodyText, idempotencyKey } = input
  if (input.expectedRecipientIds && !query) {
    await using transaction = await beginTransaction()
    const stored = await insertConversationMessage(input, transaction)
    if (stored) await transaction.commit()
    return stored
  }
  // Resolution writes this same conversation row. If it wins, the update returns no row to insert
  // from. A key visible when the statement starts skips the update. Overlapping sends can both
  // move the conversation, but ON CONFLICT stores only one message.
  const { rows } = await (query ?? write)<
    DirectMessage | { id: null }
  >(sql`/* createConversationMessage */
    /* no-mistakes: deadlock-safe -- the insert source is one conversation, updated by primary key. */
    WITH participant_check AS (
      SELECT 1 FROM conversation_participants
      WHERE conversation_id = ${conversationId}
        AND user_id = ${currentUserId}
        AND removed_at IS NULL
      LIMIT 1
    ),
    touch_conversation AS (
      UPDATE conversations SET last_activity_at = CURRENT_TIMESTAMP
      WHERE id = ${conversationId} AND EXISTS (SELECT 1 FROM participant_check)
        AND (channel_type <> 'modmail' OR (resolved_at IS NULL AND deleted_at IS NULL))
        AND NOT EXISTS (
          SELECT 1 FROM conversation_messages
          WHERE conversation_id = ${conversationId}
            AND created_by_id = ${currentUserId}
            AND idempotency_key = ${idempotencyKey}
        )
      RETURNING id
    ),
    new_message AS (
      INSERT INTO conversation_messages (
        conversation_id, kind, body_text, created_by_id, created_via, created_via_oauth_client_id,
        idempotency_key
      )
      SELECT id, 'message', ${bodyText}, ${currentUserId},
        ${provenance.createdVia}, ${provenance.oauthClientId}, ${idempotencyKey}
      FROM touch_conversation
      ON CONFLICT (conversation_id, created_by_id, idempotency_key)
        WHERE idempotency_key IS NOT NULL DO NOTHING
      RETURNING id, conversation_id, body_text, created_by_id, created_at, updated_at, deleted_at
    )
    SELECT m.* FROM participant_check LEFT JOIN new_message m ON TRUE
  `)
  // A nonparticipant gets no row. A participant whose message was not stored gets a null message.
  const stored = rows[0]
  if (!stored) return undefined
  if (stored.id !== null && input.expectedRecipientIds && query) {
    // The insert touched the same conversation row that additions and removals update before
    // commit. A fresh statement now sees any roster change that won that race. Roll back the
    // insert before scheduling notifications if the sender saw a different audience.
    const { rows: recipients } = await query<{
      user_id: string
    }>(sql`/* createConversationMessage:recipients */
      SELECT cp.user_id FROM conversation_participants cp
      JOIN users u ON u.id = cp.user_id AND u.deleted_at IS NULL
      WHERE cp.conversation_id = ${conversationId}
        AND cp.removed_at IS NULL AND cp.user_id <> ${currentUserId}
    `)
    const expected = new Set(input.expectedRecipientIds.map(id => id.toLowerCase()))
    if (recipients.length !== expected.size || recipients.some(row => !expected.has(row.user_id))) {
      throw createHttpError(412, 'Conversation recipients changed')
    }
  }
  if (stored.id !== null) return { message: stored, isReplay: false }

  const sent =
    idempotencyKey === null ? undefined : await getSentMessage(input, idempotencyKey, query)
  if (!sent) throw createHttpError(409, 'Modmail thread is no longer open')
  if (sent.body_text !== bodyText) {
    throw createCodedError(
      409,
      'This Idempotency-Key was already used for a different request.',
      IDEMPOTENCY_KEY_REUSED,
    )
  }
  return { message: sent, isReplay: true }
}

async function getSentMessage(
  { currentUserId, conversationId }: NewConversationMessage,
  idempotencyKey: string,
  query?: TransactionQuery,
): Promise<DirectMessage | undefined> {
  // Primary: a lagging replica would miss the message this key already stored.
  const { rows } = await (query ?? write)<DirectMessage>(
    sql`/* createConversationMessage:replay */
    SELECT id, conversation_id, body_text, created_by_id, created_at, updated_at, deleted_at
    FROM conversation_messages
    WHERE conversation_id = ${conversationId}
      AND created_by_id = ${currentUserId}
      AND idempotency_key = ${idempotencyKey}
    LIMIT 1
  `,
  )
  return rows[0]
}
