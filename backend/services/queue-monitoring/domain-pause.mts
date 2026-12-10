import assert from 'http-assert'
import { recordStaffOperation } from '@services/moderator-actions'
import {
  getQueueDomainControl,
  pauseQueueDomain,
  resumeQueueDomain,
} from '@services/queue-domain-controls'

const MAX_REASON_LENGTH = 500

/**
 * Pauses or resumes one domain and audits the change; a repeat of the current state is a no-op.
 * The caller has already checked that the domain is registered on the queue. The package index
 * does not export this, so only `setManagedQueueDomainPaused` reaches it outside tests.
 */
export async function setQueueDomainPaused(
  actorId: string,
  queueName: string,
  domain: string,
  input: { paused: boolean; reason?: string | null },
) {
  const reason = normalizeReason(input.reason)
  if ((await getQueueDomainControl(domain)).paused === input.paused) {
    return { success: true as const }
  }
  await recordStaffOperation(
    actorId,
    {
      actionType: input.paused ? 'queue_pause' : 'queue_resume',
      queueName,
      reason,
      metadata: { domain },
    },
    () =>
      input.paused
        ? pauseQueueDomain(domain, { userId: actorId, reason })
        : resumeQueueDomain(domain),
  )
  return { success: true as const }
}

function normalizeReason(reason: string | null | undefined): string | null {
  const trimmed = reason?.trim()
  if (!trimmed) return null
  assert(
    trimmed.length <= MAX_REASON_LENGTH,
    422,
    `Reason must be at most ${MAX_REASON_LENGTH} characters`,
  )
  return trimmed
}
