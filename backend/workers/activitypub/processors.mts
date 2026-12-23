import { boundRateLimitDeferral } from '@vouchington/queue-errors'
import { processPagedDispatcher } from '@data-stores/valkey-glide-mq/paged-dispatcher'
import { background } from '@queues/background/queues'
import {
  distributionJobId,
  enqueueDistributionPage,
  enqueueRecoverDistributions,
} from '@queues/activitypub/enqueues/publishing'
import type { Job } from 'glide-mq'
import type {
  DeliverActivityData,
  DistributeActivityData,
  RecoverDistributionsData,
} from '@queues/background/enqueues/activitypub-domain'
import { deliverActivity, POST_UNDER_REVIEW } from './processors/delivery.mts'
import { distributeActivityPage } from './processors/publishing.mts'
import { recoverDistributionsPage } from './processors/recovery.mts'

const REVIEW_RECHECK_MS = 60 * 60 * 1000
// A review nobody finishes must not keep its jobs forever.
const REVIEW_WAIT_LIMIT_MS = 30 * 24 * REVIEW_RECHECK_MS

type PagedJob<TData> = Pick<Job<TData>, 'data' | 'id' | 'name' | 'updateData' | 'moveToDelayed'>

export async function processDeliverActivityJob(
  job: Pick<Job<DeliverActivityData>, 'data' | 'timestamp' | 'moveToDelayed'>,
): Promise<unknown> {
  const outcome = await boundRateLimitDeferral(job, async () => deliverActivity(job.data))
  if (outcome.reason === POST_UNDER_REVIEW && Date.now() - job.timestamp < REVIEW_WAIT_LIMIT_MS) {
    await job.moveToDelayed(Date.now() + REVIEW_RECHECK_MS)
  }
  return outcome
}

export function processDistributeActivityJob(job: PagedJob<DistributeActivityData>) {
  return processPagedDispatcher(job, {
    dispatcher: 'activitypub',
    cursorKey: 'id',
    target: background,
    targetName: 'background',
    readAndDispatch: pageSize => distributeActivityPage(job.data, pageSize),
    continuationJobId: distributionJobId,
    enqueueNext: enqueueDistributionPage,
  })
}

export function processRecoverDistributionsJob(job: PagedJob<RecoverDistributionsData>) {
  return processPagedDispatcher(job, {
    dispatcher: 'activitypub',
    cursorKey: 'id',
    target: background,
    targetName: 'background',
    readAndDispatch: pageSize => recoverDistributionsPage(job.data, pageSize),
    enqueueNext: enqueueRecoverDistributions,
  })
}
