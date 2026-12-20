import { createWorker } from '@data-stores/valkey-glide-mq'
import { BACKGROUND_QUEUE_NAME } from '@queues/background/config'
import type { HackerNewsFlagData } from '@queues/background/enqueues/hacker-news-flags-jobs'
import { processFlags } from '../handlers.mts'

export function startFlagsWorker(readmissionOptions?: Parameters<typeof processFlags>[1]) {
  return createWorker<HackerNewsFlagData>(
    BACKGROUND_QUEUE_NAME,
    job => processFlags(job, readmissionOptions),
    { blockTimeout: 1, promotionInterval: 1, dedicatedCommandClient: true, concurrency: 1 },
  )
}
