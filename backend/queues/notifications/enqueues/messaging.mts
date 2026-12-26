import { createBackgroundEnqueue } from '@queues/background/enqueues'
import { NOTIFICATIONS_CONVERSATION_MESSAGE_JOB } from '@queues/background/enqueues/notifications-jobs'
import { replicaReadJobOptions } from '@data-stores/valkey-glide-mq/replica-read-jobs'
import type { EnqueueReturnType } from '@voucha/types'
import type { JobOptions } from 'glide-mq'

const enqueueConversationMessageNotificationJob = createBackgroundEnqueue(
  NOTIFICATIONS_CONVERSATION_MESSAGE_JOB,
)

export function enqueueConversationMessageNotification(
  conversationId: string,
  messageId: string,
  senderId: string,
): EnqueueReturnType {
  return enqueueConversationMessageNotificationJob({ conversationId, messageId, senderId }, {
    ...replicaReadJobOptions(),
    deduplication: {
      id: `processConversationMessageNotification__${conversationId}__${messageId}`,
      mode: 'debounce',
    },
  } satisfies Partial<JobOptions>)
}
