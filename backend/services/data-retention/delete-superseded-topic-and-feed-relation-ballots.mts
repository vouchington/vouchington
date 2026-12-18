import type { TransactionQuery } from '@data-stores/psql'
import type { VoteBallotTable } from './vote-ballot-tables.mts'

export function deleteTopicAndFeedRelationBallots(
  query: TransactionQuery,
  table: Extract<VoteBallotTable, `relation__${'topic' | 'rss_feed_item'}__${string}`>,
  values: [string, string, string[], string],
) {
  switch (table) {
    case 'relation__topic__related__topic__votes':
      return query<{ deleted: number }>(
        `/* deleteSupersededVoteBallots */
     WITH deleted AS (
       DELETE FROM relation__topic__related__topic__votes old
       WHERE old.entity_relation_id = $1::uuid AND old.user_id = $2::uuid
         AND old.id = ANY($3::uuid[])
         AND EXISTS (SELECT 1 FROM relation__topic__related__topic__votes newer WHERE newer.id = $4::uuid
           AND newer.entity_relation_id = old.entity_relation_id AND newer.user_id = old.user_id)
       RETURNING old.id
     )
     SELECT COUNT(*)::int AS deleted FROM deleted`,
        values,
      )
    case 'relation__topic__category__topic__votes':
      return query<{ deleted: number }>(
        `/* deleteSupersededVoteBallots */
     WITH deleted AS (
       DELETE FROM relation__topic__category__topic__votes old
       WHERE old.entity_relation_id = $1::uuid AND old.user_id = $2::uuid
         AND old.id = ANY($3::uuid[])
         AND EXISTS (SELECT 1 FROM relation__topic__category__topic__votes newer WHERE newer.id = $4::uuid
           AND newer.entity_relation_id = old.entity_relation_id AND newer.user_id = old.user_id)
       RETURNING old.id
     )
     SELECT COUNT(*)::int AS deleted FROM deleted`,
        values,
      )
    case 'relation__topic__publisher_type__topic__votes':
      return query<{ deleted: number }>(
        `/* deleteSupersededVoteBallots */
     WITH deleted AS (
       DELETE FROM relation__topic__publisher_type__topic__votes old
       WHERE old.entity_relation_id = $1::uuid AND old.user_id = $2::uuid
         AND old.id = ANY($3::uuid[])
         AND EXISTS (SELECT 1 FROM relation__topic__publisher_type__topic__votes newer WHERE newer.id = $4::uuid
           AND newer.entity_relation_id = old.entity_relation_id AND newer.user_id = old.user_id)
       RETURNING old.id
     )
     SELECT COUNT(*)::int AS deleted FROM deleted`,
        values,
      )
    case 'relation__topic__faq__post__votes':
      return query<{ deleted: number }>(
        `/* deleteSupersededVoteBallots */
     WITH deleted AS (
       DELETE FROM relation__topic__faq__post__votes old
       WHERE old.entity_relation_id = $1::uuid AND old.user_id = $2::uuid
         AND old.id = ANY($3::uuid[])
         AND EXISTS (SELECT 1 FROM relation__topic__faq__post__votes newer WHERE newer.id = $4::uuid
           AND newer.entity_relation_id = old.entity_relation_id AND newer.user_id = old.user_id)
       RETURNING old.id
     )
     SELECT COUNT(*)::int AS deleted FROM deleted`,
        values,
      )
    case 'relation__topic__related__post__votes':
      return query<{ deleted: number }>(
        `/* deleteSupersededVoteBallots */
     WITH deleted AS (
       DELETE FROM relation__topic__related__post__votes old
       WHERE old.entity_relation_id = $1::uuid AND old.user_id = $2::uuid
         AND old.id = ANY($3::uuid[])
         AND EXISTS (SELECT 1 FROM relation__topic__related__post__votes newer WHERE newer.id = $4::uuid
           AND newer.entity_relation_id = old.entity_relation_id AND newer.user_id = old.user_id)
       RETURNING old.id
     )
     SELECT COUNT(*)::int AS deleted FROM deleted`,
        values,
      )
    case 'relation__topic__related__url__votes':
      return query<{ deleted: number }>(
        `/* deleteSupersededVoteBallots */
     WITH deleted AS (
       DELETE FROM relation__topic__related__url__votes old
       WHERE old.entity_relation_id = $1::uuid AND old.user_id = $2::uuid
         AND old.id = ANY($3::uuid[])
         AND EXISTS (SELECT 1 FROM relation__topic__related__url__votes newer WHERE newer.id = $4::uuid
           AND newer.entity_relation_id = old.entity_relation_id AND newer.user_id = old.user_id)
       RETURNING old.id
     )
     SELECT COUNT(*)::int AS deleted FROM deleted`,
        values,
      )
    case 'relation__topic__faq__url__votes':
      return query<{ deleted: number }>(
        `/* deleteSupersededVoteBallots */
     WITH deleted AS (
       DELETE FROM relation__topic__faq__url__votes old
       WHERE old.entity_relation_id = $1::uuid AND old.user_id = $2::uuid
         AND old.id = ANY($3::uuid[])
         AND EXISTS (SELECT 1 FROM relation__topic__faq__url__votes newer WHERE newer.id = $4::uuid
           AND newer.entity_relation_id = old.entity_relation_id AND newer.user_id = old.user_id)
       RETURNING old.id
     )
     SELECT COUNT(*)::int AS deleted FROM deleted`,
        values,
      )
    case 'relation__topic__guide__url__votes':
      return query<{ deleted: number }>(
        `/* deleteSupersededVoteBallots */
     WITH deleted AS (
       DELETE FROM relation__topic__guide__url__votes old
       WHERE old.entity_relation_id = $1::uuid AND old.user_id = $2::uuid
         AND old.id = ANY($3::uuid[])
         AND EXISTS (SELECT 1 FROM relation__topic__guide__url__votes newer WHERE newer.id = $4::uuid
           AND newer.entity_relation_id = old.entity_relation_id AND newer.user_id = old.user_id)
       RETURNING old.id
     )
     SELECT COUNT(*)::int AS deleted FROM deleted`,
        values,
      )
    case 'relation__topic__landing_page__url__votes':
      return query<{ deleted: number }>(
        `/* deleteSupersededVoteBallots */
     WITH deleted AS (
       DELETE FROM relation__topic__landing_page__url__votes old
       WHERE old.entity_relation_id = $1::uuid AND old.user_id = $2::uuid
         AND old.id = ANY($3::uuid[])
         AND EXISTS (SELECT 1 FROM relation__topic__landing_page__url__votes newer WHERE newer.id = $4::uuid
           AND newer.entity_relation_id = old.entity_relation_id AND newer.user_id = old.user_id)
       RETURNING old.id
     )
     SELECT COUNT(*)::int AS deleted FROM deleted`,
        values,
      )
    case 'relation__topic__terms_of_service__url__votes':
      return query<{ deleted: number }>(
        `/* deleteSupersededVoteBallots */
     WITH deleted AS (
       DELETE FROM relation__topic__terms_of_service__url__votes old
       WHERE old.entity_relation_id = $1::uuid AND old.user_id = $2::uuid
         AND old.id = ANY($3::uuid[])
         AND EXISTS (SELECT 1 FROM relation__topic__terms_of_service__url__votes newer WHERE newer.id = $4::uuid
           AND newer.entity_relation_id = old.entity_relation_id AND newer.user_id = old.user_id)
       RETURNING old.id
     )
     SELECT COUNT(*)::int AS deleted FROM deleted`,
        values,
      )
    case 'relation__rss_feed_item__category__topic__votes':
      return query<{ deleted: number }>(
        `/* deleteSupersededVoteBallots */
     WITH deleted AS (
       DELETE FROM relation__rss_feed_item__category__topic__votes old
       WHERE old.entity_relation_id = $1::uuid AND old.user_id = $2::uuid
         AND old.id = ANY($3::uuid[])
         AND EXISTS (SELECT 1 FROM relation__rss_feed_item__category__topic__votes newer WHERE newer.id = $4::uuid
           AND newer.entity_relation_id = old.entity_relation_id AND newer.user_id = old.user_id)
       RETURNING old.id
     )
     SELECT COUNT(*)::int AS deleted FROM deleted`,
        values,
      )
    case 'relation__rss_feed_item__category__topic_alias__votes':
      return query<{ deleted: number }>(
        `/* deleteSupersededVoteBallots */
     WITH deleted AS (
       DELETE FROM relation__rss_feed_item__category__topic_alias__votes old
       WHERE old.entity_relation_id = $1::uuid AND old.user_id = $2::uuid
         AND old.id = ANY($3::uuid[])
         AND EXISTS (SELECT 1 FROM relation__rss_feed_item__category__topic_alias__votes newer WHERE newer.id = $4::uuid
           AND newer.entity_relation_id = old.entity_relation_id AND newer.user_id = old.user_id)
       RETURNING old.id
     )
     SELECT COUNT(*)::int AS deleted FROM deleted`,
        values,
      )
  }
}
