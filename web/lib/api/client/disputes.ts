'use client'

import { clientApi } from './instance'
import type { ReviewDispute, ReviewDisputeSummary } from '@/types/review-disputes'

export interface DisputesPage {
  disputes: ReviewDisputeSummary[]
  page_info: { has_next_page: boolean; end_cursor: string | null }
}

export function listReviewDisputesClient(options: {
  after: string
  status?: string
  mine?: boolean
}): Promise<DisputesPage> {
  return clientApi.get('/api/v1/disputes', {
    searchParams: { limit: 50, after: options.after, status: options.status, mine: options.mine },
  })
}

/** List rows are summaries; the detail read carries the claim, drafts, notes and context. */
export async function getReviewDisputeClient(disputeId: string): Promise<ReviewDispute> {
  const { dispute } = await clientApi.get<{ dispute: ReviewDispute }>(
    `/api/v1/disputes/${disputeId}`,
  )
  return dispute
}

export function createReviewDispute(data: {
  post_id: string
  topic_id?: string
  reason: string
  claim_text: string
  cf_turnstile_response?: string
}): Promise<{ dispute: ReviewDispute; is_duplicate: boolean }> {
  return clientApi.post('/api/v1/disputes', data)
}

export function updateDisputeDraft(
  disputeId: string,
  data: {
    public_response?: string
    internal_notes?: string
  },
): Promise<{ dispute: ReviewDispute }> {
  return clientApi.patch(`/api/v1/disputes/${disputeId}`, data)
}

export function approveDispute(
  disputeId: string,
  publicResponse: string,
): Promise<{ dispute: ReviewDispute }> {
  return clientApi.post(`/api/v1/disputes/${disputeId}/approval`, {
    public_response: publicResponse,
  })
}

export function sendDisputeResolution(disputeId: string): Promise<{ dispute: ReviewDispute }> {
  return clientApi.post(`/api/v1/disputes/${disputeId}/delivery`, {})
}

export function resolveDisputeRemove(
  disputeId: string,
  mode: 'remove',
): Promise<{ dispute: ReviewDispute }> {
  return clientApi.post(`/api/v1/disputes/${disputeId}/resolution`, { action: mode })
}

export function resolveDisputeAnnotate(disputeId: string): Promise<{ dispute: ReviewDispute }> {
  return clientApi.post(`/api/v1/disputes/${disputeId}/resolution`, {
    action: 'annotate',
  })
}

export function dismissDispute(disputeId: string): Promise<{ dispute: ReviewDispute }> {
  return clientApi.post(`/api/v1/disputes/${disputeId}/resolution`, { action: 'dismiss' })
}

export function rerunDisputeAI(disputeId: string): Promise<{ queued: true; run_id: string }> {
  return clientApi.post(`/api/v1/disputes/${disputeId}/resolution-drafts`, {})
}

/** The rerun request only confirms queue admission; each poll reads the saved draft separately. */
export async function reconcileDisputeAIDraft(
  before: Pick<ReviewDispute, 'id'>,
): Promise<ReviewDispute> {
  return getAuthoritativeReviewDisputeClient(before.id)
}

export async function getAuthoritativeReviewDisputeClient(id: string): Promise<ReviewDispute> {
  const { dispute } = await clientApi.get<{ dispute: ReviewDispute }>(`/api/v1/disputes/${id}`, {
    searchParams: { consistency: 'primary' },
  })
  return dispute
}
