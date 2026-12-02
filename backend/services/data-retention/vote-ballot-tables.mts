import { VOTE_SCHEMA_CONFIGS } from '@data-stores/psql/config-driven/utils/election-schema-config'
import {
  entityRelationMetadatum,
  getEntityRelationVoteTableName,
} from '@voucha/types/entities/entity-relations-metadata'

export type VoteBallotTable =
  | 'post_votes'
  | 'topic_votes'
  | 'hostname_votes'
  | 'rss_feed_item_votes'
  | 'agent_moderation_votes'
  | 'user_vouch_votes'
  | 'relation__user__category__topic__votes'
  | 'relation__post__category__topic__votes'
  | 'relation__post__category__topic_alias__votes'
  | 'relation__post__related__post__votes'
  | 'relation__post__related__url__votes'
  | 'relation__topic__related__topic__votes'
  | 'relation__topic__category__topic__votes'
  | 'relation__topic__publisher_type__topic__votes'
  | 'relation__topic__faq__post__votes'
  | 'relation__topic__related__post__votes'
  | 'relation__topic__related__url__votes'
  | 'relation__topic__faq__url__votes'
  | 'relation__topic__guide__url__votes'
  | 'relation__topic__landing_page__url__votes'
  | 'relation__topic__terms_of_service__url__votes'
  | 'relation__rss_feed_item__category__topic__votes'
  | 'relation__rss_feed_item__category__topic_alias__votes'

export type VoteBallotEntityColumn =
  | 'post_id'
  | 'topic_id'
  | 'hostname_id'
  | 'rss_feed_item_id'
  | 'agent_moderation_id'
  | 'target_user_id'
  | 'entity_relation_id'

export type VoteBallotTableConfig = {
  table: VoteBallotTable
  entityColumn: VoteBallotEntityColumn
}

/** Every concrete ballot table, with the column naming the entity being voted on. */
export const voteTables: readonly VoteBallotTableConfig[] = [
  ...VOTE_SCHEMA_CONFIGS.map(config => ({
    table: config.voteTable as VoteBallotTable,
    entityColumn: config.entityIdColumn as VoteBallotEntityColumn,
  })),
  ...entityRelationMetadatum.flatMap(metadata =>
    metadata.election
      ? [
          {
            table: getEntityRelationVoteTableName(metadata) as VoteBallotTable,
            entityColumn: 'entity_relation_id' as const,
          },
        ]
      : [],
  ),
]
