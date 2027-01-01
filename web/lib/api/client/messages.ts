'use client'

import { loadConversationRoster, type ParticipantPage } from '../conversation-roster'
import { clientApi } from './instance'
import type {
  DirectConversation,
  DirectConversationsResponse,
  DirectMessagesResponse,
  DirectMessageParticipant,
} from '@/types/messages'

export function createDirectConversation(
  userIds: string[],
  idempotencyKey: string,
): Promise<{ conversation: DirectConversation }> {
  return clientApi.post<{ conversation: DirectConversation }>(
    '/api/v1/my/messages',
    {
      user_ids: userIds,
    },
    { headers: { 'Idempotency-Key': idempotencyKey } },
  )
}

interface AddParticipantResponse {
  participant: DirectMessageParticipant
  participants: DirectMessageParticipant[]
}

export function addConversationParticipant(
  conversationId: string,
  userId: string,
): Promise<AddParticipantResponse> {
  return clientApi.post<AddParticipantResponse>(
    `/api/v1/my/messages/${conversationId}/participants`,
    { user_id: userId },
  )
}

export async function getActiveParticipants(
  conversationId: string,
): Promise<DirectMessageParticipant[]> {
  return loadConversationRoster(after =>
    clientApi.get<ParticipantPage>(`/api/v1/my/messages/${conversationId}/participants`, {
      searchParams: { limit: 50, after },
    }),
  )
}

export function removeConversationParticipant(
  conversationId: string,
  userId: string,
): Promise<void> {
  return clientApi.delete<void>(`/api/v1/my/messages/${conversationId}/participants/${userId}`)
}

export async function getConversationParticipantPolicy(conversationId: string) {
  const { conversation } = await clientApi.get<{
    conversation: { participant_add_policy: 'owner_only' | 'all_members' }
  }>(`/api/v1/my/messages/${conversationId}`)
  return conversation.participant_add_policy
}

export function updateConversationParticipantPolicy(
  conversationId: string,
  policy: 'owner_only' | 'all_members',
): Promise<{ participant_add_policy: 'owner_only' | 'all_members' }> {
  return clientApi.patch<{ participant_add_policy: 'owner_only' | 'all_members' }>(
    `/api/v1/my/messages/${conversationId}`,
    { participant_add_policy: policy },
  )
}

export function getMyMessagesClient(
  after?: string,
  limit = 50,
): Promise<DirectConversationsResponse> {
  return clientApi.get<DirectConversationsResponse>('/api/v1/my/messages', {
    searchParams: { limit, after },
  })
}

export function getDirectMessageThreadClient(
  conversationId: string,
  options?: { after?: string; limit?: number; consistency?: 'primary' },
): Promise<DirectMessagesResponse> {
  return clientApi.get<DirectMessagesResponse>(`/api/v1/my/messages/${conversationId}/messages`, {
    searchParams: {
      limit: options?.limit ?? 50,
      after: options?.after,
      consistency: options?.consistency,
    },
  })
}

export function sendDirectMessage(
  conversationId: string,
  text: string,
  idempotencyKey: string,
  expectedRecipientIds?: string[],
): Promise<{
  message: { id: string; conversation_id: string; body_text: string; created_at: string }
}> {
  return clientApi.post<{
    message: { id: string; conversation_id: string; body_text: string; created_at: string }
  }>(
    `/api/v1/my/messages/${conversationId}/messages`,
    { text, expected_recipient_ids: expectedRecipientIds },
    { headers: { 'Idempotency-Key': idempotencyKey } },
  )
}
