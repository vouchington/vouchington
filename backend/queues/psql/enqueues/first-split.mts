import { createEnqueueFunction } from '@data-stores/valkey-glide-mq'
import { PRIORITY_DEFAULT, PSQL_RETRY_OPTIONS, QUEUE_NAME } from '../config.mts'
import { psql } from '../queues.mts'
import type { EnqueueReturnType } from '@voucha/types'
import type { PsqlPartitionJobData } from '../types.mts'
const enqueue = createEnqueueFunction<PsqlPartitionJobData, 'createPartitions'>({
  queue: psql,
  queueName: QUEUE_NAME,
  jobName: 'createPartitions',
})
export function enqueueFirstSplit(
  firstSplit: NonNullable<PsqlPartitionJobData['firstSplit']>,
  delay = 0,
): EnqueueReturnType {
  return enqueue(
    // Timers must not claim an ordering sequence ahead of the jobs they guard.
    delay > 0 ? { firstSplit, firstSplitWake: true } : { firstSplit },
    {
      ...PSQL_RETRY_OPTIONS,
      priority: PRIORITY_DEFAULT,
      delay,
      ...(delay > 0 ? {} : { ordering: { key: 'operator_partitions', concurrency: 1 } }),
      removeOnComplete: true,
      removeOnFail: 100,
    },
  )
}
