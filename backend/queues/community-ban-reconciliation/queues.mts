import { createQueue } from '@data-stores/valkey-glide-mq'
import { QUEUE_NAME, type CommunityBanReconciliationData } from './config.mts'

export const communityBanReconciliationQueue = createQueue<CommunityBanReconciliationData>(
  QUEUE_NAME,
  { priorityKind: 'none' },
)
