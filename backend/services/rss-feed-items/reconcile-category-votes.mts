import type { QueryExecutor } from '@data-stores/psql'
import { upsertEntityRelationElectionVotes } from '@services/elections-votes/entity-relation/votes-upsert'
import {
  getEntityRelationMetadataOrThrow,
  type EntityRelationMetadata,
} from '@services/entity-relations/metadata'
import { RSS_FEED_CATEGORIZER_USERNAME } from '@services/users/constants'
import { getSystemUserByUsername } from '@services/users/system-users'

export type StaleCategory = {
  rss_feed_item_id: string
  topic_id: string | null
  topic_alias_id: string | null
}

type CategoryRelationKind = 'topic' | 'topic_alias'
type CategoryRelationMapping = {
  rss_feed_item_id: string
  object_id: string
}

const relationMetadata = {
  topic: getEntityRelationMetadataOrThrow({
    subjectType: 'rss_feed_item',
    objectType: 'topic',
    predicate: 'category',
  }),
  topic_alias: getEntityRelationMetadataOrThrow({
    subjectType: 'rss_feed_item',
    objectType: 'topic_alias',
    predicate: 'category',
  }),
} as const satisfies Record<CategoryRelationKind, EntityRelationMetadata>

export async function retractUnsupportedCategorizerVotes(
  staleCategories: readonly StaleCategory[],
  query: QueryExecutor,
): Promise<void> {
  const topics = new Map<string, CategoryRelationMapping>()
  const aliases = new Map<string, CategoryRelationMapping>()
  for (const { rss_feed_item_id, topic_id, topic_alias_id } of staleCategories) {
    if (topic_id) {
      topics.set(`${rss_feed_item_id}:${topic_id}`, { rss_feed_item_id, object_id: topic_id })
    }
    if (topic_alias_id) {
      aliases.set(`${rss_feed_item_id}:${topic_alias_id}`, {
        rss_feed_item_id,
        object_id: topic_alias_id,
      })
    }
  }
  if (!topics.size && !aliases.size) return
  const categorizer = await getSystemUserByUsername(RSS_FEED_CATEGORIZER_USERNAME)
  if (!categorizer) throw new Error(`Missing system user: ${RSS_FEED_CATEGORIZER_USERNAME}`)
  await Promise.all([
    retractUnsupportedCategorizerVotesForKind(
      categorizer.id,
      [...topics.values()],
      relationMetadata.topic,
      query,
    ),
    retractUnsupportedCategorizerVotesForKind(
      categorizer.id,
      [...aliases.values()],
      relationMetadata.topic_alias,
      query,
    ),
  ])
}

async function retractUnsupportedCategorizerVotesForKind(
  categorizerId: string,
  mappings: CategoryRelationMapping[],
  metadata: EntityRelationMetadata,
  query: QueryExecutor,
): Promise<void> {
  if (mappings.length === 0) return
  const params = [
    mappings.map(mapping => mapping.rss_feed_item_id),
    mappings.map(mapping => mapping.object_id),
  ]
  const { rows } =
    metadata.object_type === 'topic'
      ? await query<{ id: string }>(
          `/* reconcileRssFeedItemCategorySnapshots unsupportedRelations */
      SELECT relation.id FROM relation__rss_feed_item__category__topic relation
      JOIN unnest($1::uuid[], $2::uuid[]) AS mapping(rss_feed_item_id, object_id)
        ON relation.subject_id = mapping.rss_feed_item_id AND relation.object_id = mapping.object_id
      WHERE relation.deleted_at IS NULL AND NOT EXISTS (
        SELECT 1 FROM rss_feed_item_categories category
        WHERE category.rss_feed_item_id = mapping.rss_feed_item_id AND category.topic_id = mapping.object_id)
      ORDER BY relation.id`,
          params,
        )
      : await query<{ id: string }>(
          `/* reconcileRssFeedItemCategorySnapshots unsupportedRelations */
      SELECT relation.id FROM relation__rss_feed_item__category__topic_alias relation
      JOIN unnest($1::uuid[], $2::uuid[]) AS mapping(rss_feed_item_id, object_id)
        ON relation.subject_id = mapping.rss_feed_item_id AND relation.object_id = mapping.object_id
      WHERE relation.deleted_at IS NULL AND NOT EXISTS (
        SELECT 1 FROM rss_feed_item_categories category
        WHERE category.rss_feed_item_id = mapping.rss_feed_item_id AND category.topic_alias_id = mapping.object_id)
      ORDER BY relation.id`,
          params,
        )
  await upsertEntityRelationElectionVotes(
    categorizerId,
    rows.map(row => ({ entityId: row.id, score: 0 as const })),
    undefined,
    metadata,
    { query, enqueueVoteStats: false },
  )
}
