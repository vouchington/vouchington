import { createCodedError } from '@vouchington/sentry'
import {
  CONVERSATION_MESSAGES_REFUSED,
  CONVERSATION_PARTICIPANT_BLOCKED,
} from '@modules/on-error/error-codes'
import { write, beginTransaction } from '@data-stores/psql'
import sql from 'sql-template-strings'
import createHttpError from 'http-errors'
import { anyPairAmongUsersBlockedOrMuted } from '@services/entity-relations/check-block-mute'
import { currentUserCanMessageUsers } from './message-eligibility.mts'
import { getConversationParticipants } from './get.mts'
import { CONVERSATION_PARTICIPANT_HARD_MAX } from './participant-limits.mts'
import { admitConversationParticipants } from './participant-admission.mts'

export async function addConversationParticipant(
  currentUserId: string,
  conversationId: string,
  newUserId: string,
) {
  await using query = await beginTransaction()
  // The conversation row and its active participants arrive together so the manage-participants
  // gate (creator, or any active participant under `all_members`) is decided from one read.
  const { rows: participantRows } = await query(sql`/* addConversationParticipant:participants */
      SELECT c.created_by_id, c.participant_add_policy, cp.user_id
      FROM conversations c
      LEFT JOIN conversation_participants cp
        ON cp.conversation_id = c.id
        AND cp.removed_at IS NULL
        AND cp.user_id IS NOT NULL
      WHERE c.id = ${conversationId}
        AND c.channel_type = 'direct_message'
        AND c.deleted_at IS NULL
    `)
  const conversation = participantRows[0] as
    | { created_by_id: string | null; participant_add_policy: string }
    | undefined
  const currentParticipantIds = (participantRows as Array<{ user_id: string | null }>).flatMap(r =>
    r.user_id ? [r.user_id] : [],
  )
  const canManage =
    conversation !== undefined &&
    (conversation.created_by_id === currentUserId ||
      (conversation.participant_add_policy === 'all_members' &&
        currentParticipantIds.includes(currentUserId)))
  if (!canManage) throw createHttpError(403, 'Access denied')

  if (currentParticipantIds.includes(newUserId)) {
    throw createHttpError(409, 'User is already a participant')
  }

  const { rows: newUserRows } = await query(sql`/* addConversationParticipant:check_user */
      SELECT id, direct_messages_audience FROM users
      WHERE id = ${newUserId} AND deleted_at IS NULL
      LIMIT 1
    `)
  const newUser = (newUserRows as Array<{ id: string; direct_messages_audience: string }>)[0]
  if (!newUser) throw createHttpError(404, 'User not found')

  const canMessage = await currentUserCanMessageUsers(currentUserId, [newUser])
  if (!canMessage)
    throw createCodedError(
      403,
      'This user does not accept messages from you',
      CONVERSATION_MESSAGES_REFUSED,
    )

  if (await anyPairAmongUsersBlockedOrMuted([...currentParticipantIds, newUserId])) {
    throw createCodedError(
      403,
      'Cannot add a blocked or muted user',
      CONVERSATION_PARTICIPANT_BLOCKED,
    )
  }

  const admission = await admitConversationParticipants(query, conversationId, [
    { userId: newUserId, role: 'member' },
  ])
  if (admission.alreadyActiveIds.includes(newUserId)) {
    throw createHttpError(409, 'User is already a participant')
  }

  await query(sql`/* addConversationParticipant:record_activity */
      UPDATE conversations SET last_activity_at = CURRENT_TIMESTAMP WHERE id = ${conversationId}
    `)
  const participants = await getConversationParticipants(conversationId, {
    query,
    limit: CONVERSATION_PARTICIPANT_HARD_MAX,
  })
  const participant = participants.find(row => row.user_id === newUserId)
  if (!participant) throw new Error('Admitted participant missing from active roster')
  await query.commit()
  return { participant, participants }
}

export async function removeConversationParticipant(
  currentUserId: string,
  conversationId: string,
  targetUserId: string,
): Promise<void> {
  await using query = await beginTransaction()
  const { rows } = await query(sql`/* removeConversationParticipant:check_owner */
      SELECT created_by_id FROM conversations
      WHERE id = ${conversationId}
        AND channel_type = 'direct_message'
        AND deleted_at IS NULL
      LIMIT 1
    `)
  const conv = rows[0] as { created_by_id: string | null } | undefined
  if (!conv) throw createHttpError(404, 'Conversation not found')

  if (targetUserId === currentUserId) {
    if (conv.created_by_id === currentUserId) {
      throw createHttpError(403, 'Owner cannot leave the conversation')
    }
    await query(sql`/* removeConversationParticipant:self_leave */
        UPDATE conversation_participants
        SET removed_at = CURRENT_TIMESTAMP, removed_by_id = ${currentUserId}
        WHERE conversation_id = ${conversationId}
          AND user_id = ${currentUserId}
          AND removed_at IS NULL
      `)
  } else {
    if (conv.created_by_id !== currentUserId) {
      throw createHttpError(403, 'Only the owner can remove other participants')
    }
    const { rowCount } = await query(sql`/* removeConversationParticipant */
        UPDATE conversation_participants
        SET removed_at = CURRENT_TIMESTAMP, removed_by_id = ${currentUserId}
        WHERE conversation_id = ${conversationId}
          AND user_id = ${targetUserId}
          AND removed_at IS NULL
      `)
    if (rowCount === 0) throw createHttpError(404, 'Participant not found')
  }

  await query(sql`/* removeConversationParticipant:record_activity */
      UPDATE conversations SET last_activity_at = CURRENT_TIMESTAMP WHERE id = ${conversationId}
    `)
  await query.commit()
}

export async function updateConversationParticipantAddPolicy(
  currentUserId: string,
  conversationId: string,
  policy: 'owner_only' | 'all_members',
): Promise<void> {
  // The owner gate rides on the update itself, so a missing, deleted or foreign conversation
  // matches no row.
  const { rowCount } = await write(sql`/* updateConversationParticipantAddPolicy */
    UPDATE conversations
    SET participant_add_policy = ${policy}, last_activity_at = CURRENT_TIMESTAMP
    WHERE id = ${conversationId}
      AND channel_type = 'direct_message'
      AND deleted_at IS NULL
      AND created_by_id = ${currentUserId}
  `)
  if (rowCount === 0) throw createHttpError(403, 'Only the owner can change participant policy')
}
