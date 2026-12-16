import { createQueue } from '@data-stores/valkey-glide-mq'
import { QUEUE_NAME, type EvalRetentionData } from './config.mts'

export const evalRetentionQueue = createQueue<EvalRetentionData>(QUEUE_NAME, {
  priorityKind: 'none',
})
