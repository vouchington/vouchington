'use client'

import { clientApi } from './instance'
import type {
  CommunityClassifierSlotResponseBody,
  CommunityAutomodFeedbackInput,
  CommunityAutomodFeedbackResponseBody,
} from '@/types/api-responses'

export function recordCommunityAutomodFeedback(
  idOrSlug: string,
  sourceKey: string,
  input: CommunityAutomodFeedbackInput,
): Promise<CommunityAutomodFeedbackResponseBody> {
  return clientApi.post<CommunityAutomodFeedbackResponseBody>(
    `/api/v1/communities/${idOrSlug}/automod/recent-actions/${encodeURIComponent(sourceKey)}/feedback`,
    input,
  )
}

export function claimCommunityClassifierSlot(idOrSlug: string, fromCommunitySlug?: string) {
  return clientApi.put<CommunityClassifierSlotResponseBody>(
    `/api/v1/communities/${encodeURIComponent(idOrSlug)}/classifier-slot`,
    fromCommunitySlug ? { from_community_slug: fromCommunitySlug } : {},
  )
}

export function releaseCommunityClassifierSlot(idOrSlug: string) {
  return clientApi.delete<CommunityClassifierSlotResponseBody>(
    `/api/v1/communities/${encodeURIComponent(idOrSlug)}/classifier-slot`,
  )
}
