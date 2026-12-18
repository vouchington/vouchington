import type { TransactionQuery } from '@data-stores/psql'
import type { VoteBallotTable } from './vote-ballot-tables.mts'

export function listOlderTopicAndFeedRelationBallots(
  query: TransactionQuery,
  table: Extract<VoteBallotTable, `relation__${'topic' | 'rss_feed_item'}__${string}`>,
  values: (string | number)[],
) {
  switch (table) {
    case 'relation__topic__related__topic__votes':
      return query<{ id: string; protected_source: boolean }>(
        `/* listOlderVoteBallotsForSuperseder */
     SELECT old.id, FALSE AS protected_source FROM relation__topic__related__topic__votes old
     WHERE old.entity_relation_id = $1::uuid AND old.user_id = $2::uuid
       AND old.id < $3::uuid AND old.id < $4::uuid
       \n     ORDER BY old.id LIMIT $5`,
        values,
      )
    case 'relation__topic__category__topic__votes':
      return query<{ id: string; protected_source: boolean }>(
        `/* listOlderVoteBallotsForSuperseder */
     SELECT old.id, FALSE AS protected_source FROM relation__topic__category__topic__votes old
     WHERE old.entity_relation_id = $1::uuid AND old.user_id = $2::uuid
       AND old.id < $3::uuid AND old.id < $4::uuid
       \n     ORDER BY old.id LIMIT $5`,
        values,
      )
    case 'relation__topic__publisher_type__topic__votes':
      return query<{ id: string; protected_source: boolean }>(
        `/* listOlderVoteBallotsForSuperseder */
     SELECT old.id, FALSE AS protected_source FROM relation__topic__publisher_type__topic__votes old
     WHERE old.entity_relation_id = $1::uuid AND old.user_id = $2::uuid
       AND old.id < $3::uuid AND old.id < $4::uuid
       \n     ORDER BY old.id LIMIT $5`,
        values,
      )
    case 'relation__topic__faq__post__votes':
      return query<{ id: string; protected_source: boolean }>(
        `/* listOlderVoteBallotsForSuperseder */
     SELECT old.id, FALSE AS protected_source FROM relation__topic__faq__post__votes old
     WHERE old.entity_relation_id = $1::uuid AND old.user_id = $2::uuid
       AND old.id < $3::uuid AND old.id < $4::uuid
       \n     ORDER BY old.id LIMIT $5`,
        values,
      )
    case 'relation__topic__related__post__votes':
      return query<{ id: string; protected_source: boolean }>(
        `/* listOlderVoteBallotsForSuperseder */
     SELECT old.id, FALSE AS protected_source FROM relation__topic__related__post__votes old
     WHERE old.entity_relation_id = $1::uuid AND old.user_id = $2::uuid
       AND old.id < $3::uuid AND old.id < $4::uuid
       \n     ORDER BY old.id LIMIT $5`,
        values,
      )
    case 'relation__topic__related__url__votes':
      return query<{ id: string; protected_source: boolean }>(
        `/* listOlderVoteBallotsForSuperseder */
     SELECT old.id, FALSE AS protected_source FROM relation__topic__related__url__votes old
     WHERE old.entity_relation_id = $1::uuid AND old.user_id = $2::uuid
       AND old.id < $3::uuid AND old.id < $4::uuid
       \n     ORDER BY old.id LIMIT $5`,
        values,
      )
    case 'relation__topic__faq__url__votes':
      return query<{ id: string; protected_source: boolean }>(
        `/* listOlderVoteBallotsForSuperseder */
     SELECT old.id, FALSE AS protected_source FROM relation__topic__faq__url__votes old
     WHERE old.entity_relation_id = $1::uuid AND old.user_id = $2::uuid
       AND old.id < $3::uuid AND old.id < $4::uuid
       \n     ORDER BY old.id LIMIT $5`,
        values,
      )
    case 'relation__topic__guide__url__votes':
      return query<{ id: string; protected_source: boolean }>(
        `/* listOlderVoteBallotsForSuperseder */
     SELECT old.id, FALSE AS protected_source FROM relation__topic__guide__url__votes old
     WHERE old.entity_relation_id = $1::uuid AND old.user_id = $2::uuid
       AND old.id < $3::uuid AND old.id < $4::uuid
       \n     ORDER BY old.id LIMIT $5`,
        values,
      )
    case 'relation__topic__landing_page__url__votes':
      return query<{ id: string; protected_source: boolean }>(
        `/* listOlderVoteBallotsForSuperseder */
     SELECT old.id, FALSE AS protected_source FROM relation__topic__landing_page__url__votes old
     WHERE old.entity_relation_id = $1::uuid AND old.user_id = $2::uuid
       AND old.id < $3::uuid AND old.id < $4::uuid
       \n     ORDER BY old.id LIMIT $5`,
        values,
      )
    case 'relation__topic__terms_of_service__url__votes':
      return query<{ id: string; protected_source: boolean }>(
        `/* listOlderVoteBallotsForSuperseder */
     SELECT old.id, FALSE AS protected_source FROM relation__topic__terms_of_service__url__votes old
     WHERE old.entity_relation_id = $1::uuid AND old.user_id = $2::uuid
       AND old.id < $3::uuid AND old.id < $4::uuid
       \n     ORDER BY old.id LIMIT $5`,
        values,
      )
    case 'relation__rss_feed_item__category__topic__votes':
      return query<{ id: string; protected_source: boolean }>(
        `/* listOlderVoteBallotsForSuperseder */
     SELECT old.id, FALSE AS protected_source FROM relation__rss_feed_item__category__topic__votes old
     WHERE old.entity_relation_id = $1::uuid AND old.user_id = $2::uuid
       AND old.id < $3::uuid AND old.id < $4::uuid
       \n     ORDER BY old.id LIMIT $5`,
        values,
      )
    case 'relation__rss_feed_item__category__topic_alias__votes':
      return query<{ id: string; protected_source: boolean }>(
        `/* listOlderVoteBallotsForSuperseder */
     SELECT old.id, FALSE AS protected_source FROM relation__rss_feed_item__category__topic_alias__votes old
     WHERE old.entity_relation_id = $1::uuid AND old.user_id = $2::uuid
       AND old.id < $3::uuid AND old.id < $4::uuid
       \n     ORDER BY old.id LIMIT $5`,
        values,
      )
  }
}
