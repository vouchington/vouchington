import { read, beginTransaction, type TransactionQuery } from '@data-stores/psql'
import sql from 'sql-template-strings'
import { userHasLiveCommunityStaffRole } from '@services/community-member-vacations/live-staff'
import { admitConversationParticipants } from './participant-admission.mts'
import {
  insertConversationMessage,
  type NewConversationMessage,
  type StoredConversationMessage,
} from './conversation-message-insert.mts'

/**
 * First post in a staff-only thread. The caller already found no active participant row.
 * A live owner or moderator is admitted through the cap in the same transaction as the message.
 */
export async function createModInternalMessageForLiveStaff(
  input: NewConversationMessage,
  observedTime?: Date | null,
  query?: TransactionQuery,
): Promise<StoredConversationMessage | undefined> {
  const { rows } = await (query ?? read)<{ community_id: string | null }>(
    sql`/* createModInternalMessageForLiveStaff */
      SELECT community_id
      FROM conversations
      WHERE id = ${input.conversationId}
        AND channel_type = 'mod_internal'
        AND deleted_at IS NULL
      LIMIT 1
    `,
  )
  const communityId = rows[0]?.community_id
  if (!communityId) return undefined

  if (query) return createLiveStaffMessage(input, communityId, query, observedTime)
  await using transaction = await beginTransaction()
  const stored = await createLiveStaffMessage(input, communityId, transaction, observedTime)
  if (stored) await transaction.commit()
  return stored
}

async function createLiveStaffMessage(
  input: NewConversationMessage,
  communityId: string,
  query: TransactionQuery,
  observedTime?: Date | null,
): Promise<StoredConversationMessage | undefined> {
  const { currentUserId, conversationId } = input
  const live = await userHasLiveCommunityStaffRole(currentUserId, communityId, {
    observedTime,
    query,
  })
  if (!live) return undefined

  await admitConversationParticipants(query, conversationId, [
    { userId: currentUserId, role: 'admin' },
  ])
  return insertConversationMessage(input, query)
}
