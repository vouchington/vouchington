import { runWithTransaction, type TransactionQuery } from '@data-stores/psql'
import {
  createTopicClaimNotification,
  type TopicClaimDecision,
} from '@services/notifications/create-topic-claim-notification'
import { enqueueCommunityLifecycleNotificationPush } from '@services/notifications/create-community-lifecycle-notification'
import type { TopicClaim } from './config.mts'

export async function commitTopicClaimDecision(
  decision: TopicClaimDecision,
  decide: (transaction: TransactionQuery) => Promise<TopicClaim>,
): Promise<TopicClaim> {
  const result = await runWithTransaction(undefined, async transaction => {
    const claim = await decide(transaction)
    const notifications = await createTopicClaimNotification(transaction, claim, decision)
    return { claim, notifications }
  })
  // The insert trigger saved the push intent with the decision. Recovery can retry a failed enqueue.
  await enqueueCommunityLifecycleNotificationPush(result.notifications)
  return result.claim
}
