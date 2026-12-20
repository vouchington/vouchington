import {
  readmitHackerNewsLookupPage,
  prepareHackerNewsLookupReadmissionWindow,
} from '@services/urls/hacker-news-lookup-readmission'
import { processRetainedSweep } from '@data-stores/valkey-glide-mq'
import { backgroundHandler } from '@queues/background/enqueues/define-handler'
import {
  FLAG_JOB,
  REPAIR_JOB,
  READMISSION_JOB,
  type HackerNewsFlagData,
  type LookupReadmissionCursor,
} from '@queues/background/enqueues/hacker-news-flags-jobs'
import { hackerNewsFlagsConfig, getHackerNewsFlagsLimit } from '@queues/hacker-news-flags/config'
import { refreshUrlHackerNewsFlags } from './processors/url-page.mts'
import { repairHackerNewsFlags } from './processors/repair-page.mts'
import { recomputeHackerNewsFlags } from './processors/recompute.mts'
import type { Job } from 'glide-mq'

export const hackerNewsFlagsHandlers = [
  backgroundHandler(FLAG_JOB, job => processFlags(job)),
  backgroundHandler(REPAIR_JOB, job => processFlags(job)),
  backgroundHandler(READMISSION_JOB, job => processFlags(job)),
]
export async function processFlags(
  job: Job<HackerNewsFlagData>,
  readmissionOptions?: Parameters<typeof readmitHackerNewsLookupPage>[1],
) {
  await hackerNewsFlagsConfig.waitForInitialization()
  const size = getHackerNewsFlagsLimit('batch_size')
  return processRetainedSweep<HackerNewsFlagData, { hasMore: boolean }>(job, async save => {
    const next =
      job.name === FLAG_JOB.name && job.data.kind === 'url' && typeof job.data.urlId === 'string'
        ? await refreshUrlHackerNewsFlags(job.data, size, recomputeHackerNewsFlags)
        : job.name === REPAIR_JOB.name && job.data.kind === 'repair'
          ? await repairHackerNewsFlags(job.data, size, recomputeHackerNewsFlags)
          : job.name === READMISSION_JOB.name && job.data.kind === 'readmission'
            ? await readmit(job.data, save, readmissionOptions)
            : invalidJob()
    // Persist page progress only after domain work commits; the initial readmission window is saved before I/O.
    if (next) await save(next)
    return { hasMore: next !== null }
  })
}
function invalidJob(): never {
  throw new Error('Invalid Hacker News flags job')
}

async function readmit(
  data: LookupReadmissionCursor,
  save: (data: HackerNewsFlagData) => Promise<void>,
  options: Parameters<typeof readmitHackerNewsLookupPage>[1],
) {
  const window = await prepareHackerNewsLookupReadmissionWindow(data.window)
  if (!window) return null
  const cursor = data.window ? data : { ...data, window }
  if (!data.window) await save(cursor)
  const result = await readmitHackerNewsLookupPage(
    {
      after: cursor.after,
      window: cursor.window,
      urlIds: cursor.urlIds,
    },
    options,
  )
  return result.hasMore ? { ...cursor, window: result.window, after: result.after } : null
}
