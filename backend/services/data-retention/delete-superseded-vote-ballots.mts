import { deleteTopicAndFeedRelationBallots } from './delete-superseded-topic-and-feed-relation-ballots.mts'
import type { TransactionQuery } from '@data-stores/psql'
import type { VoteBallotTable } from './vote-ballot-tables.mts'

export function deleteSupersededVoteBallots(
  query: TransactionQuery,
  table: VoteBallotTable,
  values: [string, string, string[], string],
) {
  switch (table) {
    case 'post_votes':
      return query<{ deleted: number }>(
        `/* deleteSupersededVoteBallots */
     WITH deleted AS (
       DELETE FROM post_votes old
       WHERE old.post_id = $1::uuid AND old.user_id = $2::uuid
         AND old.id = ANY($3::uuid[])
         AND EXISTS (SELECT 1 FROM post_votes newer WHERE newer.id = $4::uuid
           AND newer.post_id = old.post_id AND newer.user_id = old.user_id)
       RETURNING old.id, old.score
     ), tallied AS (
  INSERT INTO post_vote_retained_daily_counts (day, count)
  SELECT (uuid_extract_timestamp(id) AT TIME ZONE 'UTC')::date, COUNT(*)
  FROM deleted
  WHERE score IS NOT NULL
  GROUP BY 1
  ORDER BY 1
  ON CONFLICT (day) DO UPDATE
    SET count = post_vote_retained_daily_counts.count + EXCLUDED.count
  RETURNING day
)
     SELECT COUNT(*)::int AS deleted FROM deleted`,
        values,
      )
    case 'topic_votes':
      return query<{ deleted: number }>(
        `/* deleteSupersededVoteBallots */
     WITH deleted AS (
       DELETE FROM topic_votes old
       WHERE old.topic_id = $1::uuid AND old.user_id = $2::uuid
         AND old.id = ANY($3::uuid[])
         AND EXISTS (SELECT 1 FROM topic_votes newer WHERE newer.id = $4::uuid
           AND newer.topic_id = old.topic_id AND newer.user_id = old.user_id)
       RETURNING old.id
     )
     SELECT COUNT(*)::int AS deleted FROM deleted`,
        values,
      )
    case 'hostname_votes':
      return query<{ deleted: number }>(
        `/* deleteSupersededVoteBallots */
     WITH deleted AS (
       DELETE FROM hostname_votes old
       WHERE old.hostname_id = $1::uuid AND old.user_id = $2::uuid
         AND old.id = ANY($3::uuid[])
         AND EXISTS (SELECT 1 FROM hostname_votes newer WHERE newer.id = $4::uuid
           AND newer.hostname_id = old.hostname_id AND newer.user_id = old.user_id)
       RETURNING old.id
     )
     SELECT COUNT(*)::int AS deleted FROM deleted`,
        values,
      )
    case 'rss_feed_item_votes':
      return query<{ deleted: number }>(
        `/* deleteSupersededVoteBallots */
     WITH deleted AS (
       DELETE FROM rss_feed_item_votes old
       WHERE old.rss_feed_item_id = $1::uuid AND old.user_id = $2::uuid
         AND old.id = ANY($3::uuid[])
         AND EXISTS (SELECT 1 FROM rss_feed_item_votes newer WHERE newer.id = $4::uuid
           AND newer.rss_feed_item_id = old.rss_feed_item_id AND newer.user_id = old.user_id)
       RETURNING old.id
     )
     SELECT COUNT(*)::int AS deleted FROM deleted`,
        values,
      )
    case 'agent_moderation_votes':
      return query<{ deleted: number }>(
        `/* deleteSupersededVoteBallots */
     WITH deleted AS (
       DELETE FROM agent_moderation_votes old
       WHERE old.agent_moderation_id = $1::uuid AND old.user_id = $2::uuid
         AND old.id = ANY($3::uuid[])
         AND EXISTS (SELECT 1 FROM agent_moderation_votes newer WHERE newer.id = $4::uuid
           AND newer.agent_moderation_id = old.agent_moderation_id AND newer.user_id = old.user_id)
       RETURNING old.id
     )
     SELECT COUNT(*)::int AS deleted FROM deleted`,
        values,
      )
    case 'user_vouch_votes':
      return query<{ deleted: number }>(
        `/* deleteSupersededVoteBallots */
     WITH deleted AS (
       DELETE FROM user_vouch_votes old
       WHERE old.target_user_id = $1::uuid AND old.user_id = $2::uuid
         AND old.id = ANY($3::uuid[])
         AND EXISTS (SELECT 1 FROM user_vouch_votes newer WHERE newer.id = $4::uuid
           AND newer.target_user_id = old.target_user_id AND newer.user_id = old.user_id)
       RETURNING old.id
     )
     SELECT COUNT(*)::int AS deleted FROM deleted`,
        values,
      )
    case 'relation__user__category__topic__votes':
      return query<{ deleted: number }>(
        `/* deleteSupersededVoteBallots */
     WITH deleted AS (
       DELETE FROM relation__user__category__topic__votes old
       WHERE old.entity_relation_id = $1::uuid AND old.user_id = $2::uuid
         AND old.id = ANY($3::uuid[])
         AND EXISTS (SELECT 1 FROM relation__user__category__topic__votes newer WHERE newer.id = $4::uuid
           AND newer.entity_relation_id = old.entity_relation_id AND newer.user_id = old.user_id)
       RETURNING old.id
     )
     SELECT COUNT(*)::int AS deleted FROM deleted`,
        values,
      )
    case 'relation__post__category__topic__votes':
      return query<{ deleted: number }>(
        `/* deleteSupersededVoteBallots */
     WITH deleted AS (
       DELETE FROM relation__post__category__topic__votes old
       WHERE old.entity_relation_id = $1::uuid AND old.user_id = $2::uuid
         AND old.id = ANY($3::uuid[])
         AND EXISTS (SELECT 1 FROM relation__post__category__topic__votes newer WHERE newer.id = $4::uuid
           AND newer.entity_relation_id = old.entity_relation_id AND newer.user_id = old.user_id)
       RETURNING old.id
     )
     SELECT COUNT(*)::int AS deleted FROM deleted`,
        values,
      )
    case 'relation__post__category__topic_alias__votes':
      return query<{ deleted: number }>(
        `/* deleteSupersededVoteBallots */
     WITH deleted AS (
       DELETE FROM relation__post__category__topic_alias__votes old
       WHERE old.entity_relation_id = $1::uuid AND old.user_id = $2::uuid
         AND old.id = ANY($3::uuid[])
         AND EXISTS (SELECT 1 FROM relation__post__category__topic_alias__votes newer WHERE newer.id = $4::uuid
           AND newer.entity_relation_id = old.entity_relation_id AND newer.user_id = old.user_id)
       RETURNING old.id
     )
     SELECT COUNT(*)::int AS deleted FROM deleted`,
        values,
      )
    case 'relation__post__related__post__votes':
      return query<{ deleted: number }>(
        `/* deleteSupersededVoteBallots */
     WITH deleted AS (
       DELETE FROM relation__post__related__post__votes old
       WHERE old.entity_relation_id = $1::uuid AND old.user_id = $2::uuid
         AND old.id = ANY($3::uuid[])
         AND EXISTS (SELECT 1 FROM relation__post__related__post__votes newer WHERE newer.id = $4::uuid
           AND newer.entity_relation_id = old.entity_relation_id AND newer.user_id = old.user_id)
       RETURNING old.id
     )
     SELECT COUNT(*)::int AS deleted FROM deleted`,
        values,
      )
    case 'relation__post__related__url__votes':
      return query<{ deleted: number }>(
        `/* deleteSupersededVoteBallots */
     WITH deleted AS (
       DELETE FROM relation__post__related__url__votes old
       WHERE old.entity_relation_id = $1::uuid AND old.user_id = $2::uuid
         AND old.id = ANY($3::uuid[])
         AND EXISTS (SELECT 1 FROM relation__post__related__url__votes newer WHERE newer.id = $4::uuid
           AND newer.entity_relation_id = old.entity_relation_id AND newer.user_id = old.user_id)
       RETURNING old.id
     )
     SELECT COUNT(*)::int AS deleted FROM deleted`,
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
      return deleteTopicAndFeedRelationBallots(query, table, values)
  }
}
