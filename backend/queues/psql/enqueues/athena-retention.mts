import { createEnqueueFunction } from '@data-stores/valkey-glide-mq'
import { DATA_RETENTION_RETRY_OPTIONS, PRIORITY_DEFAULT, QUEUE_NAME } from '../config.mts'
import { psql } from '../queues.mts'
import type { AthenaRetentionData } from '../types.mts'

const enqueue = createEnqueueFunction<AthenaRetentionData, 'continueAthenaRetention'>({
  queue: psql,
  queueName: QUEUE_NAME,
  jobName: 'continueAthenaRetention',
})

export function enqueueAthenaRetention({ runDate, table }: AthenaRetentionData) {
  return enqueue(
    { runDate, table },
    {
      jobId: `athena-retention__${runDate}__${table}`,
      priority: PRIORITY_DEFAULT + 10,
      ordering: { key: 'psql:athena-retention', concurrency: 1 },
      ...DATA_RETENTION_RETRY_OPTIONS,
      removeOnComplete: true,
      removeOnFail: true,
    },
  )
}
