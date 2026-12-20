import { randomUUID } from 'node:crypto'
import { awaitReportedEnqueueAdmission } from '@data-stores/valkey-glide-mq'
import { createBackgroundBulkEnqueue, createBackgroundEnqueue } from '@queues/background/enqueues'
import {
  FLAG_JOB,
  REPAIR_JOB,
  READMISSION_JOB,
} from '@queues/background/enqueues/hacker-news-flags-jobs'
import { hackerNewsFlagsConfig, getHackerNewsFlagsLimit } from './config.mts'

// Each event survives an overlapping pass, including transitions during a retained sweep.
const enqueue = createBackgroundBulkEnqueue(FLAG_JOB, (urlId: string) => ({
  data: { kind: 'url' as const, urlId },
  opts: { jobId: `hn-flags__${urlId}__${randomUUID()}` },
}))
export function enqueueHackerNewsFlagsBestEffort(urlIds: string[]): Promise<void> {
  return awaitReportedEnqueueAdmission(async () => {
    await hackerNewsFlagsConfig.waitForInitialization()
    const ids = [...new Set(urlIds)]
    const size = getHackerNewsFlagsLimit('batch_size')
    for (let offset = 0; offset < ids.length; offset += size) {
      // oxlint-disable-next-line no-await-in-loop -- bounded admission backpressure.
      await enqueue(ids.slice(offset, offset + size))
    }
  })
}

const enqueueRepair = createBackgroundEnqueue(REPAIR_JOB)
const enqueueReadmission = createBackgroundEnqueue(READMISSION_JOB)
export function enqueueHackerNewsFlagRepair() {
  return enqueueRepair({ kind: 'repair' })
}
export function enqueueHackerNewsLookupReadmission() {
  return enqueueReadmission({ kind: 'readmission' })
}
