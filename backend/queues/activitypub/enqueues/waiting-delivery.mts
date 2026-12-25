import { createHash } from 'node:crypto'
import { enqueueBulkReactivatingFinished } from '@data-stores/valkey-glide-mq/enqueue-or-reactivate'
import { getBackgroundOrderingConcurrency } from '@queues/background/config'
import { createBackgroundBulkEnqueue } from '@queues/background/enqueues'
import type { DeliverActivityData } from '@queues/background/enqueues/activitypub-domain'
import {
  ACTIVITYPUB_HELD_DELIVERY_JOB,
  ACTIVITYPUB_RETRY_DELIVERY_JOB,
} from '@queues/background/enqueues/activitypub-jobs'
import { background } from '@queues/background/queues'

export type PostDeliveryData = Extract<DeliverActivityData, { postId: string }>
type RetryInput = { data: DeliverActivityData; delayMs: number }

/** A lane keeps the slot of a delayed job, so a wait must never happen in the lane all servers share. */
const addRetries = createBackgroundBulkEnqueue(
  ACTIVITYPUB_RETRY_DELIVERY_JOB,
  ({ data, delayMs }: RetryInput) => ({
    data,
    opts: {
      jobId: retryJobId(data),
      delay: delayMs,
      ordering: serverLane(data.inboxUrl),
    },
  }),
)

const addHeld = createBackgroundBulkEnqueue(
  ACTIVITYPUB_HELD_DELIVERY_JOB,
  (data: PostDeliveryData) => ({
    data,
    opts: { jobId: heldJobId(data), ordering: waitingLane('activitypub:held', data.postId) },
  }),
)

/** Tries a delivery again later, behind the other failed deliveries to the same server. */
export async function enqueueDeliveryRetry(
  data: DeliverActivityData,
  delayMs: number,
): Promise<void> {
  await enqueueBulkReactivatingFinished({
    queue: background,
    inputs: [{ data, delayMs }],
    jobIdOf: input => retryJobId(input.data),
    enqueueBulk: addRetries,
  })
}

/** Keeps a delivery until its post leaves review, behind the other deliveries of that post. */
export async function enqueueHeldDelivery(data: PostDeliveryData): Promise<void> {
  await enqueueBulkReactivatingFinished({
    queue: background,
    inputs: [data],
    jobIdOf: heldJobId,
    enqueueBulk: addHeld,
  })
}

/** One delivery at a time to this server, so a server that hangs holds up only its own. */
export function serverLane(inboxUrl: string) {
  return waitingLane('activitypub:retry', hashKey(new URL(inboxUrl).host))
}

function waitingLane(configKey: 'activitypub:retry' | 'activitypub:held', entity: string) {
  return {
    key: `${configKey}:${entity}`,
    concurrency: getBackgroundOrderingConcurrency(configKey),
  }
}

/** Names one activity for one inbox. */
export function deliveryKey(data: DeliverActivityData): string {
  return `${data.activityId}__${hashKey(data.inboxUrl)}`
}

function retryJobId(data: DeliverActivityData): string {
  return `ap-retry__${deliveryKey(data)}`
}

function heldJobId(data: DeliverActivityData): string {
  return `ap-held__${deliveryKey(data)}`
}

function hashKey(value: string): string {
  return createHash('sha256').update(value).digest('hex').slice(0, 32)
}
