import { createFinishedJobReactivation } from '@vouchington/worker-runtime/glide-mq'
import { workerQueuePrefix } from '@data-stores/valkey-core/glide-mq-client'
import { createRetryingCommandClient } from './glide-mq-command-client.mts'
import { terminalJobRemovalClient } from './terminal-job-removal.mts'

/**
 * Adds jobs whose custom id is held only by a finished record, on this app's worker queues. A
 * conflict or a live job skips the id; the durable source offers the row again on its next pass.
 */
export const enqueueBulkReactivatingFinished = createFinishedJobReactivation({
  prefix: workerQueuePrefix,
  openClient: () => {
    const dedicated = createRetryingCommandClient('terminal-job-reactivation')
    return { client: terminalJobRemovalClient(dedicated.client), close: () => dedicated.close() }
  },
})
