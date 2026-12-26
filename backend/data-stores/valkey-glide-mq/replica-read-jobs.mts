import type { JobOptions } from 'glide-mq'
import { DynamicConfig } from '@data-stores/valkey-core/dynamic-config'
import { getBoundedPositiveIntegerField } from 'valkyries/dynamic-config'

const defaultFields = { delay_ms: 5_000 }
export const replicaReadJobsMaxValues = { delay_ms: 300_000 }

export const replicaReadJobsConfig = new DynamicConfig({
  key: 'replica-read-jobs-work-config',
  fieldTypes: { delay_ms: 'number' },
  defaultFields,
})

/**
 * Options for a job that reads, on the replica, the row whose write enqueued it. The delay gives the
 * replica time to receive the write. The attempts cover a longer lag: the job throws
 * `ReplicaRowMissingError` when the row is missing, and each retry waits at least the delay again.
 */
export function replicaReadJobOptions() {
  const delay = getBoundedPositiveIntegerField(replicaReadJobsConfig, 'delay_ms', {
    defaultValue: defaultFields.delay_ms,
    maxValue: replicaReadJobsMaxValues.delay_ms,
  })
  return {
    delay,
    attempts: 3,
    backoff: { type: 'exponential', delay, jitter: 0.5 },
  } satisfies Partial<JobOptions>
}
