import { createWorker } from '@data-stores/valkey-glide-mq'
import { BACKGROUND_QUEUE_NAME } from '@queues/background/config'
import type { BackgroundHandler } from '@queues/background/types'

/** Use a private Valkey namespace. Poll ranked continuations promptly between retained pages. */
export function startBackgroundSweepWorker(handlers: readonly BackgroundHandler[]) {
  const byName = new Map(handlers.map(handler => [handler.job.name, handler]))
  return createWorker(
    BACKGROUND_QUEUE_NAME,
    async job => {
      const handler = byName.get(job.name)
      if (!handler) throw new Error(`Unexpected sweep: ${job.name}`)
      return handler.handle(job)
    },
    {
      blockTimeout: 1,
      promotionInterval: 1,
      dedicatedCommandClient: true,
      concurrency: 1,
    },
  )
}
