import { write, type TransactionQuery } from '@data-stores/psql'
import sql from 'sql-template-strings'

export async function touchTestConversation(query: TransactionQuery, conversationId: string) {
  await query(sql`/* touchTestConversation */
    UPDATE conversations SET last_activity_at = CURRENT_TIMESTAMP WHERE id = ${conversationId}
  `)
}

type CreateTestConversationOptions = {
  createdById: string
  title?: string
  postId?: string
}

type CreateTestDirectConversationOptions = {
  user1Id: string
  user2Id: string
  lastActivityAt?: string
}

export async function createTestDirectConversation(options: CreateTestDirectConversationOptions) {
  const insert = options.lastActivityAt
    ? sql`/* createTestDirectConversation */
        INSERT INTO conversations (channel_type, title, created_by_id, last_activity_at)
        VALUES ('direct_message', '', ${options.user1Id}, ${options.lastActivityAt})
        RETURNING id`
    : sql`/* createTestDirectConversation */
        INSERT INTO conversations (channel_type, title, created_by_id)
        VALUES ('direct_message', '', ${options.user1Id})
        RETURNING id`
  const { rows: convRows } = await write(insert)
  const conversationId = convRows[0].id as string

  await write(sql`/* createTestDirectConversation:participants */
    INSERT INTO conversation_participants (conversation_id, user_id, role, participant_slot)
    VALUES
      (${conversationId}, ${options.user1Id}, 'owner', 1),
      (${conversationId}, ${options.user2Id}, 'member', 2)
  `)

  return { id: conversationId }
}

export async function createTestConversation(options: CreateTestConversationOptions) {
  const title = options.title ?? 'Test Conversation'

  const query = sql`/* createTestConversation */
    INSERT INTO conversations (created_by_id, title`
  if (options.postId) {
    query.append(sql`, post_id`)
  }
  query.append(sql`)
    VALUES (${options.createdById}, ${title}`)
  if (options.postId) {
    query.append(sql`, ${options.postId}`)
  }
  query.append(sql`)
    RETURNING id`)

  const { rows } = await write(query)
  const conversation = rows[0]

  return { id: conversation.id as string }
}

type TestConversationParticipant = {
  user_id: string
  role: string
}

export async function getTestConversationParticipants(
  conversationId: string,
): Promise<TestConversationParticipant[]> {
  const { rows } = await write(sql`/* getTestConversationParticipants */
    SELECT user_id, role FROM conversation_participants
    WHERE conversation_id = ${conversationId} AND removed_at IS NULL
  `)
  return rows as TestConversationParticipant[]
}

type GetTestConversationThreadFields = {
  assigned_moderator_user_id: string | null
  assigned_at: Date | null
  resolved_at: Date | null
  resolved_by_id: string | null
}

type CreateTestGroupConversationOptions = {
  createdById: string
  memberUserIds: string[]
}

export async function createTestGroupConversation(options: CreateTestGroupConversationOptions) {
  const { rows: convRows } = await write(sql`/* createTestGroupConversation */
    INSERT INTO conversations (channel_type, title, created_by_id)
    VALUES ('direct_message', '', ${options.createdById})
    RETURNING id
  `)
  const conversationId = convRows[0].id as string

  const ownerUserId = options.createdById
  const memberUserIds = [...options.memberUserIds]
  // UNION ALL keeps duplicate inputs so the active-participant unique index rejects them.
  await write(sql`/* createTestGroupConversation:participants */
    INSERT INTO conversation_participants (conversation_id, user_id, role, participant_slot)
    SELECT ${conversationId}::uuid, participant.user_id, participant.role,
      (participant.ordinal + 1)::smallint
    FROM (
      SELECT ${ownerUserId}::uuid AS user_id,
        'owner'::conversation_participant_roles AS role, 0::bigint AS ordinal
      UNION ALL
      SELECT member.user_id, 'member'::conversation_participant_roles, member.ordinal
      FROM UNNEST(${memberUserIds}::uuid[]) WITH ORDINALITY AS member(user_id, ordinal)
    ) AS participant
    ORDER BY participant.ordinal
  `)

  return { id: conversationId }
}

export async function removeTestConversationParticipant(
  conversationId: string,
  userId: string,
): Promise<void> {
  await write(sql`/* removeTestConversationParticipant */
    UPDATE conversation_participants
    SET removed_at = CURRENT_TIMESTAMP, removed_by_id = ${userId}
    WHERE conversation_id = ${conversationId}
      AND user_id = ${userId}
      AND removed_at IS NULL
  `)
}

export async function getTestConversationThreadFields(
  conversationId: string,
): Promise<GetTestConversationThreadFields> {
  const { rows } = await write(sql`/* getTestConversationThreadFields */
    SELECT assigned_moderator_user_id, assigned_at, resolved_at, resolved_by_id
    FROM conversations WHERE id = ${conversationId}
  `)
  return rows[0] as GetTestConversationThreadFields
}

type CreateTestModmailThreadOptions = {
  communityId: string
  subjectUserId: string
  modUserId: string
  title?: string
  lastActivityAt?: string
}

export async function createTestModmailThread(options: CreateTestModmailThreadOptions) {
  const insert = options.lastActivityAt
    ? sql`/* createTestModmailThread */
        INSERT INTO conversations (
          channel_type, title, community_id, subject_user_id, created_by_id, last_activity_at
        )
        VALUES (
          'modmail', ${options.title ?? ''}, ${options.communityId}, ${options.subjectUserId}, ${options.subjectUserId}, ${options.lastActivityAt}
        )
        RETURNING id`
    : sql`/* createTestModmailThread */
        INSERT INTO conversations (
          channel_type, title, community_id, subject_user_id, created_by_id
        )
        VALUES (
          'modmail', ${options.title ?? ''}, ${options.communityId}, ${options.subjectUserId}, ${options.subjectUserId}
        )
        RETURNING id`
  const { rows: convRows } = await write(insert)
  const conversationId = convRows[0].id as string

  await write(sql`/* createTestModmailThread:participants */
    INSERT INTO conversation_participants (conversation_id, user_id, role, participant_slot)
    VALUES
      (${conversationId}, ${options.subjectUserId}, 'member', 1),
      (${conversationId}, ${options.modUserId}, 'admin', 2)
  `)

  return { id: conversationId }
}
export { createTestDirectMessage, createTestConversationMessage } from './conversation-messages.mts'
