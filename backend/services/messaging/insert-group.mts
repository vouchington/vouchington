import { creationFingerprint, requireCreationReplay } from '@modules/utils/creation-replay'
import type { TransactionQuery } from '@data-stores/psql'
import sql from 'sql-template-strings'
import type { DirectConversation } from './types.mts'

export async function insertGroup(
  currentUserId: string,
  recipientUserIds: string[],
  idempotencyKey: string | null,
  query: TransactionQuery,
) {
  const fingerprint = creationFingerprint(idempotencyKey, recipientUserIds.toSorted())
  const { rows } = await query<DirectConversation>(sql`/* createGroupConversation */
    INSERT INTO conversations (channel_type, title, created_by_id, idempotency_key, creation_fingerprint)
    VALUES ('direct_message', '', ${currentUserId}, ${idempotencyKey}, ${fingerprint})
    ON CONFLICT (idempotency_key, created_by_id) WHERE idempotency_key IS NOT NULL DO NOTHING
    RETURNING id, channel_type, title, created_at, created_by_id, updated_at
  `)
  if (rows[0]) return { conversation: rows[0], created: true }

  // Read the winner in the same primary transaction. A replica could miss the new group
  // or show a former participant as active. Replays must never add participants again.
  const existing = await query<DirectConversation>(sql`/* createGroupConversation:replay */
    SELECT c.id, c.channel_type, c.title, c.created_at, c.created_by_id, c.updated_at
    FROM conversations c JOIN conversation_participants p ON p.conversation_id = c.id
    WHERE c.idempotency_key = ${idempotencyKey} AND c.created_by_id = ${currentUserId}
      AND c.creation_fingerprint = ${fingerprint} AND c.deleted_at IS NULL AND c.channel_type = 'direct_message'
      AND p.user_id = ${currentUserId} AND p.removed_at IS NULL
  `)
  return { conversation: requireCreationReplay(existing.rows[0]), created: false }
}
