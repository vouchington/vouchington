'use client'

import { clientApi } from './instance'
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

export async function getActiveParticipants(
  conversationId: string,
): Promise<DirectMessageParticipant[]> {
  // The participant hard cap is 50, but a runtime pagination limit can lower the page size.
  const participants: DirectMessageParticipant[] = []
  let after: string | undefined
  for (let page = 0; page < 50; page++) {
    // oxlint-disable-next-line no-await-in-loop -- each cursor comes from the preceding page.
    const response = await clientApi.get<{
      results: DirectMessageParticipant[]
      page_info: { has_next_page: boolean; end_cursor: string | null }
    }>(`/api/v1/my/messages/${conversationId}/participants`, { searchParams: { limit: 50, after } })
    participants.push(...response.results)
    if (!response.page_info.has_next_page) return participants
    const next = response.page_info.end_cursor
    if (!next || next === after) break
    after = next
  }
  throw new Error('Incomplete group conversation roster')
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
  options?: { after?: string; limit?: number },
): Promise<DirectMessagesResponse> {
  return clientApi.get<DirectMessagesResponse>(`/api/v1/my/messages/${conversationId}/messages`, {
    searchParams: { limit: options?.limit ?? 50, after: options?.after },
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
