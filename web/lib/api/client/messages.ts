'use client'

import { clientApi } from './instance'
import { messageSendIdempotency } from './message-send-idempotency'
import type {
  DirectConversation,
  DirectConversationsResponse,
  DirectMessagesResponse,
  DirectMessageParticipant,
} from '@/types/messages'

export function createDirectConversation(
  userIds: string[],
): Promise<{ conversation: DirectConversation }> {
  return clientApi.post<{ conversation: DirectConversation }>('/api/v1/my/messages', {
    user_ids: userIds,
  })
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

export function removeConversationParticipant(
  conversationId: string,
  userId: string,
): Promise<void> {
  return clientApi.delete<void>(`/api/v1/my/messages/${conversationId}/participants/${userId}`)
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
  options?: { after?: string; limit?: number },
): Promise<DirectMessagesResponse> {
  return clientApi.get<DirectMessagesResponse>(`/api/v1/my/messages/${conversationId}/messages`, {
    searchParams: { limit: options?.limit ?? 50, after: options?.after },
  })
}

export function sendDirectMessage(
  conversationId: string,
  text: string,
): Promise<{
  message: { id: string; conversation_id: string; body_text: string; created_at: string }
}> {
  const endpoint = `/api/v1/my/messages/${conversationId}/messages`
  return messageSendIdempotency.run({ endpoint, text }, idempotencyKey =>
    clientApi.post<{
      message: { id: string; conversation_id: string; body_text: string; created_at: string }
    }>(endpoint, { text }, { headers: { 'Idempotency-Key': idempotencyKey } }),
  )
}
