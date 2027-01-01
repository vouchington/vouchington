'use client'

import { readUntilAborted } from './progress-reads'
import { clientApi } from './instance'
import type { ModerationAppeal, ModerationAppealSummary } from '@/types/appeals'

export interface AppealsPage {
  appeals: ModerationAppealSummary[]
  page_info: { has_next_page: boolean; end_cursor: string | null }
}

export function listModerationAppealsClient(options: {
  after: string
  status?: string
  mine?: boolean
}): Promise<AppealsPage> {
  return clientApi.get('/api/v1/appeals', {
    searchParams: { limit: 50, after: options.after, status: options.status, mine: options.mine },
  })
}

/** List rows are summaries; the detail read carries the reason, drafts, notes and decision. */
export async function getModerationAppealClient(appealId: string): Promise<ModerationAppeal> {
  const { appeal } = await clientApi.get<{ appeal: ModerationAppeal }>(
    `/api/v1/appeals/${appealId}`,
  )
  return appeal
}

export function createModerationAppeal(data: {
  target_type: 'warning' | 'ban' | 'removal' | 'suspension'
  target_id?: string
  post_removal_kind?: 'platform' | 'community'
  appeal_reason: string
  cf_turnstile_response?: string
}): Promise<{ appeal: ModerationAppeal; isDuplicate: boolean }> {
  return clientApi.post('/api/v1/appeals', data)
}

export function updateAppealDraft(
  appealId: string,
  data: {
    public_response?: string
    internal_notes?: string
  },
): Promise<{ appeal: ModerationAppeal }> {
  return clientApi.patch(`/api/v1/appeals/${appealId}`, data)
}

export function approveAppeal(
  appealId: string,
  publicResponse: string,
): Promise<{ appeal: ModerationAppeal }> {
  return clientApi.post(`/api/v1/appeals/${appealId}/approval`, { public_response: publicResponse })
}

export function sendAppealResolution(appealId: string): Promise<{ appeal: ModerationAppeal }> {
  return clientApi.post(`/api/v1/appeals/${appealId}/delivery`, {})
}

export function resolveAppeal(
  appealId: string,
  action: 'accept' | 'reduce' | 'deny',
): Promise<{ appeal: ModerationAppeal }> {
  return clientApi.post(`/api/v1/appeals/${appealId}/resolution`, { action })
}

const RERUN_POLL_ATTEMPTS = 20
const RERUN_POLL_DELAY_MS = 3000

export class AppealDraftReconciliationTimeoutError extends Error {
  override name = 'AppealDraftReconciliationTimeoutError'
}

export function getAuthoritativeModerationAppealClient(
  appealId: string,
  signal?: AbortSignal,
): Promise<ModerationAppeal> {
  return clientApi
    .get<{ appeal: ModerationAppeal }>(`/api/v1/appeals/${appealId}`, {
      searchParams: { consistency: 'primary' },
      signal,
    })
    .then(response => response.appeal)
}

export function isAppealDraftReconciliationComplete(refreshed: ModerationAppeal): boolean {
  return (
    refreshed.status === 'resolved' ||
    refreshed.approved_at !== null ||
    refreshed.sent_at !== null ||
    refreshed.resolved_at !== null ||
    (typeof refreshed.ai_draft_requested_run_id === 'string' &&
      refreshed.ai_draft_run_id === refreshed.ai_draft_requested_run_id)
  )
}

export function enqueueAppealAIDraftRerun(
  appealId: string,
): Promise<{ queued: true; rerun_by_id: string; run_id: string }> {
  return clientApi.post(`/api/v1/appeals/${appealId}/resolution-drafts`, {})
}

export async function reconcileAppealAIDraft(
  appeal: ModerationAppeal,
  signal?: AbortSignal,
): Promise<{ appeal: ModerationAppeal }> {
  return { appeal: await pollForUpdatedAppealDraft(appeal, signal) }
}

async function pollForUpdatedAppealDraft(
  appeal: ModerationAppeal,
  signal?: AbortSignal,
  attempt = 0,
): Promise<ModerationAppeal> {
  const refreshed = signal
    ? await readUntilAborted(
        requestSignal => getAuthoritativeModerationAppealClient(appeal.id, requestSignal),
        signal,
      )
    : await getAuthoritativeModerationAppealClient(appeal.id)
  signal?.throwIfAborted()
  if (isAppealDraftReconciliationComplete(refreshed)) return refreshed
  if (attempt + 1 === RERUN_POLL_ATTEMPTS) {
    throw new AppealDraftReconciliationTimeoutError(
      'The AI draft is still processing. Refresh to check again.',
    )
  }
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', abort)
      resolve()
    }, RERUN_POLL_DELAY_MS)
    function abort() {
      clearTimeout(timer)
      reject(new DOMException('Aborted', 'AbortError'))
    }
    signal?.addEventListener('abort', abort, { once: true })
  })
  return pollForUpdatedAppealDraft(appeal, signal, attempt + 1)
}
