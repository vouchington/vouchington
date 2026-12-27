import type { TransactionQuery } from '@data-stores/psql'
import sql from 'sql-template-strings'

export type TopicClaimDecision = 'verified' | 'rejected' | 'revoked'

export async function createTopicClaimNotification(
  query: TransactionQuery,
  claim: { id: string; claimant_user_id: string; topic_id: string },
  decision: TopicClaimDecision,
) {
  const kind = `topic_claim_${decision}`
  const { rows } = await query<{ id: string }>(sql`/* createTopicClaimNotification */
    INSERT INTO notifications (user_id, entity_type, kind, event_key, target_path)
    VALUES (${claim.claimant_user_id}, 'topic_claim', ${kind}, ${`${kind}:${claim.id}`}, ${`/topic-claims/${claim.topic_id}`})
    ON CONFLICT (user_id, event_key) WHERE event_key IS NOT NULL DO NOTHING
    RETURNING id
  `)
  return rows.map(row => ({ userId: claim.claimant_user_id, notificationId: row.id }))
}
