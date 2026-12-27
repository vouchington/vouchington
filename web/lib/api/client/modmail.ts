'use client'

import { clientApi } from './instance'
import { messageSendIdempotency } from './message-send-idempotency'
import type { PageInfo } from '@/types/api-responses'
import type {
  CommunityModmailInboxResponseBody,
  CommunityModmailThread,
} from '@/types/api-responses/community-modmail'

export type ModmailThread = CommunityModmailThread
export type ModmailInboxResponseBody = CommunityModmailInboxResponseBody

export interface ModmailMessage {
  id: string
  conversation_id: string
  body_text: string
  created_by_id: string | null
  sender_username?: string | null
  created_at: string
}

export interface ModmailMessagesResponseBody {
  results: ModmailMessage[]
  page_info: PageInfo
}

export function getModmailInboxClient(
  communitySlug: string,
  options?: { after?: string },
): Promise<ModmailInboxResponseBody> {
  const params = options?.after ? `?after=${encodeURIComponent(options.after)}` : ''
  return clientApi.get<ModmailInboxResponseBody>(
    `/api/v1/communities/${encodeURIComponent(communitySlug)}/modmail${params}`,
  )
}

export function openModmailThread(
  communitySlug: string,
  subjectUserId?: string,
): Promise<{ thread: ModmailThread }> {
  return clientApi.post<{ thread: ModmailThread }>(
    `/api/v1/communities/${encodeURIComponent(communitySlug)}/modmail`,
    subjectUserId ? { subject_user_id: subjectUserId } : {},
  )
}

export function openModmailThreadForReport(
  communitySlug: string,
  reportId: string,
): Promise<{ conversation: { id: string } }> {
  return clientApi.post<{ conversation: { id: string } }>(
    `/api/v1/communities/${encodeURIComponent(communitySlug)}/reports/${encodeURIComponent(reportId)}/modmail`,
    {},
  )
}

export function getModmailThreadClient(
  communitySlug: string,
  conversationId: string,
): Promise<{ thread: ModmailThread }> {
  return clientApi.get<{ thread: ModmailThread }>(
    `/api/v1/communities/${encodeURIComponent(communitySlug)}/modmail/${conversationId}`,
  )
}

export function getModmailMessagesClient(
  communitySlug: string,
  conversationId: string,
  options?: { after?: string },
): Promise<ModmailMessagesResponseBody> {
  const params = options?.after ? `?after=${encodeURIComponent(options.after)}` : ''
  const path = `/api/v1/communities/${encodeURIComponent(communitySlug)}/modmail/${conversationId}/messages${params}`
  return clientApi.get<ModmailMessagesResponseBody>(path)
}

export function sendModmailMessage(
  communitySlug: string,
  conversationId: string,
  text: string,
): Promise<{ message: ModmailMessage }> {
  const endpoint = `/api/v1/communities/${encodeURIComponent(communitySlug)}/modmail/${conversationId}/messages`
  return messageSendIdempotency.run({ endpoint, text }, idempotencyKey =>
    clientApi.post<{ message: ModmailMessage }>(
      endpoint,
      { text },
      { headers: { 'Idempotency-Key': idempotencyKey } },
    ),
  )
}

export function resolveModmailThread(
  communitySlug: string,
  conversationId: string,
): Promise<{ thread: ModmailThread }> {
  return clientApi.patch<{ thread: ModmailThread }>(
    `/api/v1/communities/${encodeURIComponent(communitySlug)}/modmail/${conversationId}`,
    { resolved: true },
  )
}
