import { createBulkEnqueueFunction, createEnqueueFunction } from '@data-stores/valkey-glide-mq'
import { enqueueBulkReactivatingFinished } from '@data-stores/valkey-glide-mq/enqueue-or-reactivate'
import type { ScheduledJobManifest } from '@modules/scheduled-job-manifest'
import { getDeployEnvironment } from '@ts-shared/deploy-environment'
import type { EnqueueReturnType } from '@voucha/types'
import {
  COPYRIGHT_HISTORY_RETENTION_JOB_NAME,
  copyrightHistoryRetentionContinuationJobId,
  PRIORITY_DEFAULT,
  PSQL_RETRY_OPTIONS,
  QUEUE_NAME,
} from '../config.mts'
import type { JobOptions } from 'glide-mq'
import { psql } from '../queues.mts'
import type {
  CopyrightHistoryCursor,
  CopyrightHistoryFamily,
  CopyrightHistoryRetentionJobData,
  PsqlJobPayloads,
} from '../types.mts'

const COPYRIGHT_HISTORY_CRON = '17 4 1 * *'
const copyrightHistorySchedules = [
  [
    'repeatReviews',
    'copyright-repeat-review-retention',
    'Retire expired standalone repeat-infringer reviews',
  ],
  [
    'deliveryReplay',
    'copyright-delivery-replay-retention',
    'Retire expired standalone copyright delivery replay history',
  ],
] as const satisfies readonly (readonly [CopyrightHistoryFamily, string, string])[]

const copyrightHistoryRetentionOrdering = (family: CopyrightHistoryFamily) => ({
  key: `copyright:history-retention:${family}`,
  concurrency: 1,
})

function copyrightHistoryBaseOptions(family: CopyrightHistoryFamily) {
  return {
    ...PSQL_RETRY_OPTIONS,
    priority: getDeployEnvironment() === 'staging' ? PRIORITY_DEFAULT + 10 : PRIORITY_DEFAULT,
    ordering: copyrightHistoryRetentionOrdering(family),
  }
}

function getCopyrightHistoryRetentionScheduleOptions(family: CopyrightHistoryFamily): JobOptions {
  return {
    ...copyrightHistoryBaseOptions(family),
    removeOnComplete: 100,
    removeOnFail: 100,
  }
}

function getCopyrightHistoryRetentionContinuationOptions(
  data: HistoryContinuationData,
): JobOptions {
  const jobId = copyrightHistoryRetentionContinuationJobId(data)
  return {
    ...copyrightHistoryBaseOptions(data.family),
    jobId,
    deduplication: { id: jobId, mode: 'simple' },
    removeOnComplete: true,
    removeOnFail: true,
  }
}

const enqueueHistoryRetention = createEnqueueFunction<
  PsqlJobPayloads[typeof COPYRIGHT_HISTORY_RETENTION_JOB_NAME],
  typeof COPYRIGHT_HISTORY_RETENTION_JOB_NAME
>({
  queue: psql,
  queueName: QUEUE_NAME,
  jobName: COPYRIGHT_HISTORY_RETENTION_JOB_NAME,
})

/** Enqueues the first page of a standalone monthly copyright history family. */
export function enqueueCopyrightHistoryRetention(
  data: Pick<CopyrightHistoryRetentionJobData, 'family'>,
): EnqueueReturnType {
  return enqueueHistoryRetention(data, getCopyrightHistoryRetentionScheduleOptions(data.family))
}

type HistoryContinuationData = {
  family: CopyrightHistoryFamily
  cutoff: string
  cursor: CopyrightHistoryCursor
}

const enqueueBulkHistoryRetentionContinuations = createBulkEnqueueFunction({
  queue: psql,
  queueName: QUEUE_NAME,
  jobName: COPYRIGHT_HISTORY_RETENTION_JOB_NAME,
  buildJob: (data: HistoryContinuationData) => ({
    data: data satisfies PsqlJobPayloads[typeof COPYRIGHT_HISTORY_RETENTION_JOB_NAME],
    opts: getCopyrightHistoryRetentionContinuationOptions(data),
  }),
})

/** Enqueues the next bounded page for a single copyright history family under one cutoff. */
export function enqueueCopyrightHistoryRetentionContinuation(data: HistoryContinuationData) {
  return enqueueBulkReactivatingFinished({
    queue: psql,
    inputs: [data],
    jobIdOf: copyrightHistoryRetentionContinuationJobId,
    enqueueBulk: enqueueBulkHistoryRetentionContinuations,
  })
}

export function copyrightHistoryRetentionSchedules(): ScheduledJobManifest['jobs'] {
  return copyrightHistorySchedules.map(([family, schedulerId, description]) => ({
    schedulerId,
    repeat: { pattern: COPYRIGHT_HISTORY_CRON },
    template: {
      name: COPYRIGHT_HISTORY_RETENTION_JOB_NAME,
      data: { family } satisfies CopyrightHistoryRetentionJobData,
      opts: () => getCopyrightHistoryRetentionScheduleOptions(family),
    },
    environment: 'deployed' as const,
    operatorSurfaces: [
      {
        kind: 'scheduled-jobs' as const,
        id: schedulerId,
        schedule: COPYRIGHT_HISTORY_CRON,
        description,
        trigger: () => enqueueCopyrightHistoryRetention({ family }),
      },
    ],
  }))
}
