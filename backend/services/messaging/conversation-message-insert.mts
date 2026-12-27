import sql from 'sql-template-strings'
import createHttpError from 'http-errors'
import { write, type TransactionQuery } from '@data-stores/psql'
import type { ContentProvenance } from '@voucha/types/entities/content-provenance'
import type { DirectMessage } from './types.mts'

export async function insertConversationMessage(
  currentUserId: string,
  provenance: ContentProvenance,
  conversationId: string,
  bodyText: string,
  query?: TransactionQuery,
): Promise<DirectMessage | undefined> {
  // Resolution writes this same row. If it wins, the update returns no row to insert from.
  const { rows } = await (query ?? write)<
    DirectMessage | { id: null }
  >(sql`/* createConversationMessage */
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
      RETURNING id
    ),
    new_message AS (
      INSERT INTO conversation_messages (
        conversation_id, kind, body_text, created_by_id, created_via, created_via_oauth_client_id
      )
      SELECT id, 'message', ${bodyText}, ${currentUserId},
        ${provenance.createdVia}, ${provenance.oauthClientId}
      FROM touch_conversation
      RETURNING id, conversation_id, body_text, created_by_id, created_at, updated_at, deleted_at
    )
    SELECT m.* FROM participant_check LEFT JOIN new_message m ON TRUE
  `)
  // A nonparticipant gets no row. A participant whose thread closed gets a null message.
  const message = rows[0]
  if (message?.id === null) throw createHttpError(409, 'Modmail thread is no longer open')
  return message
}
