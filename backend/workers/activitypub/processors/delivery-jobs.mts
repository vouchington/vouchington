import {
  boundRateLimitDeferral,
  MIN_RATE_LIMIT_DELAY_MS,
  UnrecoverableError,
} from '@vouchington/queue-errors'
import {
  enqueueDeliveryRetry,
  enqueueHeldDelivery,
  type PostDeliveryData,
} from '@queues/activitypub/enqueues/waiting-delivery'
import { POST_UNDER_REVIEW } from '@services/activitypub-delivery'
import type { DeliverActivityData } from '@queues/background/enqueues/activitypub-domain'
import type { Job } from 'glide-mq'
import { deliverActivity } from './delivery.mts'

const FIRST_RETRY_MS = 60 * 1000
const RETRY_WINDOW_MS = 17 * 60 * 60 * 1000
const REVIEW_RECHECK_MS = 60 * 60 * 1000
// A review nobody finishes must not keep its jobs forever.
const REVIEW_WAIT_LIMIT_MS = 30 * 24 * REVIEW_RECHECK_MS

/**
 * The first try. A failed one moves to the lane of its server, because these few slots are shared by
 * all. A failed goodbye does not: the hourly recovery sends it again.
 */
export async function processDeliverActivityJob(job: Pick<Job<DeliverActivityData>, 'data'>) {
  return keepHeld(job.data, await deliverOrRetryLater(job.data))
}

/**
 * Later tries, one at a time per server. Deliveries behind a dead server may have waited for its
 * whole retry window already; each of those gets a single try.
 */
export async function processRetryDeliveryJob(
  job: Pick<Job<DeliverActivityData>, 'data' | 'timestamp'>,
) {
  try {
    const outcome = await boundRateLimitDeferral(job, () => deliverActivity(job.data), {
      maxAgeMs: RETRY_WINDOW_MS,
    })
    return await keepHeld(job.data, outcome)
  } catch (err) {
    if (Date.now() - job.timestamp < RETRY_WINDOW_MS) throw err
    const final = new UnrecoverableError(err instanceof Error ? err.message : String(err))
    final.cause = err
    throw final
  }
}

/** Waits for a review to end. The job at the head of a post's lane is the only one that rechecks. */
export async function processHeldDeliveryJob(
  job: Pick<Job<PostDeliveryData>, 'data' | 'timestamp' | 'moveToDelayed'>,
) {
  const outcome = await deliverOrRetryLater(job.data)
  if (outcome.reason === POST_UNDER_REVIEW && Date.now() - job.timestamp < REVIEW_WAIT_LIMIT_MS) {
    await job.moveToDelayed(Date.now() + REVIEW_RECHECK_MS)
  }
  return outcome
}

async function deliverOrRetryLater(
  data: DeliverActivityData,
): Promise<{ delivered: boolean; reason?: string }> {
  try {
    return await deliverActivity(data)
  } catch (err) {
    // A goodbye throws only for a fault of ours: its server's failures wait for the hourly recovery.
    if (err instanceof UnrecoverableError || data.activityType === 'Leave') throw err
    await enqueueDeliveryRetry(data, getRequestedDelayMs(err) ?? FIRST_RETRY_MS)
    return { delivered: false, reason: 'retry-queued' }
  }
}

async function keepHeld<TOutcome extends { reason?: string }>(
  data: DeliverActivityData,
  outcome: TOutcome,
): Promise<TOutcome> {
  if (outcome.reason === POST_UNDER_REVIEW && 'postId' in data) await enqueueHeldDelivery(data)
  return outcome
}

/** The wait a server asked for with `Retry-After`, already clamped by the rate-limit signal. */
function getRequestedDelayMs(error: unknown): number | undefined {
  const delayMs = (error as { delayMs?: unknown } | null)?.delayMs
  return typeof delayMs === 'number' ? Math.max(delayMs, MIN_RATE_LIMIT_DELAY_MS) : undefined
}
