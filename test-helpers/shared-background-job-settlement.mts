import {
  DEFAULT_FLUSH_TIMEOUT_MS,
  settleRunnableQueueJobs,
  type ShimTestQueue,
} from '@vouchington/worker-runtime/testing'

let sharedQueue: ShimTestQueue | undefined

export function registerSharedBackgroundQueue(queue: ShimTestQueue): void {
  sharedQueue = queue
}

/** Wait for runnable jobs before counting pool sockets. Delayed and suspended jobs stay parked. */
export async function settleSharedBackgroundJobs(
  flushTimeoutMs = DEFAULT_FLUSH_TIMEOUT_MS,
): Promise<boolean> {
  if (!sharedQueue || (sharedQueue.workers.size === 0 && sharedQueue.activeWorkers.size === 0)) {
    return false
  }
  await settleRunnableQueueJobs(sharedQueue, flushTimeoutMs)
  return true
}
