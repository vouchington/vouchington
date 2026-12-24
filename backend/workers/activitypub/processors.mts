import { processPagedDispatcher } from '@data-stores/valkey-glide-mq/paged-dispatcher'
import { background } from '@queues/background/queues'
import {
  distributionJobId,
  enqueueDistributionPage,
  enqueueRecoverDistributions,
} from '@queues/activitypub/enqueues/publishing'
import type { Job } from 'glide-mq'
import type {
  DistributeActivityData,
  RecoverDistributionsData,
} from '@queues/background/enqueues/activitypub-domain'
import { distributeActivityPage } from './processors/publishing.mts'
import { recoverDistributionsPage } from './processors/recovery.mts'

type PagedJob<TData> = Pick<Job<TData>, 'data' | 'id' | 'name' | 'updateData' | 'moveToDelayed'>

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
