import { listOlderTopicAndFeedRelationBallots } from './list-older-topic-and-feed-relation-ballots.mts'
import type { TransactionQuery } from '@data-stores/psql'
import type { VoteBallotTable } from './vote-ballot-tables.mts'

export function listOlderVoteBallotsForSuperseder(
  query: TransactionQuery,
  table: VoteBallotTable,
  values: (string | number)[],
) {
  switch (table) {
    case 'post_votes':
      return query<{ id: string; protected_source: boolean }>(
        `/* listOlderVoteBallotsForSuperseder */
     SELECT old.id, COALESCE((
       old.id >= $6::uuid AND old.outbound_activitypub_distributed_at IS NULL
       AND (old.outbound_activitypub_like_activity_id IS NOT NULL
         OR old.outbound_activitypub_original_like_activity_id IS NOT NULL)
     ), FALSE) AS protected_source FROM post_votes old
     WHERE old.post_id = $1::uuid AND old.user_id = $2::uuid
       AND old.id < $3::uuid AND old.id < $4::uuid
       AND old.ballot_retention_deferred_at IS NULL
     ORDER BY old.id LIMIT $5`,
        values,
      )
    case 'topic_votes':
      return query<{ id: string; protected_source: boolean }>(
        `/* listOlderVoteBallotsForSuperseder */
     SELECT old.id, FALSE AS protected_source FROM topic_votes old
     WHERE old.topic_id = $1::uuid AND old.user_id = $2::uuid
       AND old.id < $3::uuid AND old.id < $4::uuid
       \n     ORDER BY old.id LIMIT $5`,
        values,
      )
    case 'hostname_votes':
      return query<{ id: string; protected_source: boolean }>(
        `/* listOlderVoteBallotsForSuperseder */
     SELECT old.id, FALSE AS protected_source FROM hostname_votes old
     WHERE old.hostname_id = $1::uuid AND old.user_id = $2::uuid
       AND old.id < $3::uuid AND old.id < $4::uuid
       \n     ORDER BY old.id LIMIT $5`,
        values,
      )
    case 'rss_feed_item_votes':
      return query<{ id: string; protected_source: boolean }>(
        `/* listOlderVoteBallotsForSuperseder */
     SELECT old.id, FALSE AS protected_source FROM rss_feed_item_votes old
     WHERE old.rss_feed_item_id = $1::uuid AND old.user_id = $2::uuid
       AND old.id < $3::uuid AND old.id < $4::uuid
       \n     ORDER BY old.id LIMIT $5`,
        values,
      )
    case 'agent_moderation_votes':
      return query<{ id: string; protected_source: boolean }>(
        `/* listOlderVoteBallotsForSuperseder */
     SELECT old.id, FALSE AS protected_source FROM agent_moderation_votes old
     WHERE old.agent_moderation_id = $1::uuid AND old.user_id = $2::uuid
       AND old.id < $3::uuid AND old.id < $4::uuid
       \n     ORDER BY old.id LIMIT $5`,
        values,
      )
    case 'user_vouch_votes':
      return query<{ id: string; protected_source: boolean }>(
        `/* listOlderVoteBallotsForSuperseder */
     SELECT old.id, FALSE AS protected_source FROM user_vouch_votes old
     WHERE old.target_user_id = $1::uuid AND old.user_id = $2::uuid
       AND old.id < $3::uuid AND old.id < $4::uuid
       \n     ORDER BY old.id LIMIT $5`,
        values,
      )
    case 'relation__user__category__topic__votes':
      return query<{ id: string; protected_source: boolean }>(
        `/* listOlderVoteBallotsForSuperseder */
     SELECT old.id, FALSE AS protected_source FROM relation__user__category__topic__votes old
     WHERE old.entity_relation_id = $1::uuid AND old.user_id = $2::uuid
       AND old.id < $3::uuid AND old.id < $4::uuid
       \n     ORDER BY old.id LIMIT $5`,
        values,
      )
    case 'relation__post__category__topic__votes':
      return query<{ id: string; protected_source: boolean }>(
        `/* listOlderVoteBallotsForSuperseder */
     SELECT old.id, FALSE AS protected_source FROM relation__post__category__topic__votes old
     WHERE old.entity_relation_id = $1::uuid AND old.user_id = $2::uuid
       AND old.id < $3::uuid AND old.id < $4::uuid
       \n     ORDER BY old.id LIMIT $5`,
        values,
      )
    case 'relation__post__category__topic_alias__votes':
      return query<{ id: string; protected_source: boolean }>(
        `/* listOlderVoteBallotsForSuperseder */
     SELECT old.id, FALSE AS protected_source FROM relation__post__category__topic_alias__votes old
     WHERE old.entity_relation_id = $1::uuid AND old.user_id = $2::uuid
       AND old.id < $3::uuid AND old.id < $4::uuid
       \n     ORDER BY old.id LIMIT $5`,
        values,
      )
    case 'relation__post__related__post__votes':
      return query<{ id: string; protected_source: boolean }>(
        `/* listOlderVoteBallotsForSuperseder */
     SELECT old.id, FALSE AS protected_source FROM relation__post__related__post__votes old
     WHERE old.entity_relation_id = $1::uuid AND old.user_id = $2::uuid
       AND old.id < $3::uuid AND old.id < $4::uuid
       \n     ORDER BY old.id LIMIT $5`,
        values,
      )
    case 'relation__post__related__url__votes':
      return query<{ id: string; protected_source: boolean }>(
        `/* listOlderVoteBallotsForSuperseder */
     SELECT old.id, FALSE AS protected_source FROM relation__post__related__url__votes old
     WHERE old.entity_relation_id = $1::uuid AND old.user_id = $2::uuid
       AND old.id < $3::uuid AND old.id < $4::uuid
       \n     ORDER BY old.id LIMIT $5`,
        values,
      )
    case 'relation__topic__related__topic__votes':
    case 'relation__topic__category__topic__votes':
    case 'relation__topic__publisher_type__topic__votes':
    case 'relation__topic__faq__post__votes':
    case 'relation__topic__related__post__votes':
    case 'relation__topic__related__url__votes':
    case 'relation__topic__faq__url__votes':
    case 'relation__topic__guide__url__votes':
    case 'relation__topic__landing_page__url__votes':
    case 'relation__topic__terms_of_service__url__votes':
    case 'relation__rss_feed_item__category__topic__votes':
    case 'relation__rss_feed_item__category__topic_alias__votes':
      return listOlderTopicAndFeedRelationBallots(query, table, values)
  }
}
