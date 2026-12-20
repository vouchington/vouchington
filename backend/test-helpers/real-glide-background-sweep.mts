import { createWorker } from '@data-stores/valkey-glide-mq'
import { BACKGROUND_QUEUE_NAME } from '@queues/background/config'
import type { Job } from 'glide-mq'

/** Use a private Valkey namespace. Poll ranked continuations promptly between retained pages. */
export function startBackgroundSweepWorker<TData>(
  processPage: (job: Job<TData>) => Promise<unknown>,
) {
  return createWorker<TData>(BACKGROUND_QUEUE_NAME, processPage, {
    blockTimeout: 1,
    promotionInterval: 1,
    dedicatedCommandClient: true,
    concurrency: 1,
  })
}
