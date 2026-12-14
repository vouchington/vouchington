import { createBulkEnqueueFunction } from '@data-stores/valkey-glide-mq'
import { enqueueBulkReactivatingFinished } from '@data-stores/valkey-glide-mq/enqueue-or-reactivate'
import {
  COPYRIGHT_CASE_PURGE_JOB_NAME,
  copyrightCasePurgeJobId,
  getCopyrightCasePurgeJobOptions,
  QUEUE_NAME,
} from '../config.mts'
import { psql } from '../queues.mts'
import type { PsqlJobPayloads } from '../types.mts'

const enqueueBulk = createBulkEnqueueFunction({
  queue: psql,
  queueName: QUEUE_NAME,
  jobName: COPYRIGHT_CASE_PURGE_JOB_NAME,
  sensitive: true,
  buildJob: (data: PsqlJobPayloads[typeof COPYRIGHT_CASE_PURGE_JOB_NAME]) => ({
    data,
    opts: getCopyrightCasePurgeJobOptions(data.noticeId),
  }),
})

/** Monthly admission reactivates finished jobs, keeping one job identity per case. */
export function enqueueCopyrightCasePurgeBatch(noticeIds: readonly string[]) {
  return enqueueBulkReactivatingFinished({
    queue: psql,
    inputs: noticeIds.map(noticeId => ({ noticeId })),
    jobIdOf: data => copyrightCasePurgeJobId(data.noticeId),
    enqueueBulk,
  })
}
