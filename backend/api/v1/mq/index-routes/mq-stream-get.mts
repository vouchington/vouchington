import { apiSseFrame } from '@vouchington/utils/api-response-contract'
import { getAllQueueStats } from '@data-stores/valkey-glide-mq/get-queue-stats'
import { aggregateQueueStats } from '@vouchington/worker-runtime/glide-mq'
import type { Context } from '@jongleberry/api-server'
import onError from '@modules/on-error'
import { currentUserCanAccessQueueStats } from '@services/queue-monitoring'
import app from '../../../app.mts'
import { requireAuthAndRateLimit } from '../../../response-helpers.mts'
import { startSSE } from '../../../sse-helpers.mts'
import '../scheduled-jobs.mts'

import { createQueueStatsTicker } from '../queue-stats-ticker-helpers.mts'
import { QUEUE_NAMES } from './shared.mts'

const subscribe = createQueueStatsTicker(async () => {
  const queues = await getAllQueueStats(QUEUE_NAMES)
  const stats = aggregateQueueStats(queues)
  return apiSseFrame('GET:/api/v1/mq/stream', { event: 'stats', data: { stats, queues } })
}, onError)

app.route('/api/v1/mq/stream').get(async (ctx: Context) => {
  await requireAuthAndRateLimit(ctx, currentUserCanAccessQueueStats, 'GET:/api/v1/mq/stream')

  const { stream, pipelinePromise, lifecycleSignal } = startSSE(ctx)
  stream.on('error', onError)

  const unsubscribe = subscribe(stream)
  const stopStream = () => {
    unsubscribe()
    if (!stream.destroyed && !stream.writableEnded) stream.end()
  }
  if (lifecycleSignal.aborted) stopStream()
  else lifecycleSignal.addEventListener('abort', stopStream, { once: true })

  try {
    await pipelinePromise
  } finally {
    lifecycleSignal.removeEventListener('abort', stopStream)
    stopStream()
  }
})
