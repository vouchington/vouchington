import { write } from '@data-stores/psql'
import { caches } from '@services/entity-cache/caches'
import { invalidate } from '@services/entity-cache/invalidate'
import sql from 'sql-template-strings'
import { getTopicsWorkLimit } from './work-limits.mts'

/** One more than the largest page, so a cached first page still knows whether another follows. */
export const TOPIC_HIERARCHY_CACHED_IDS = 101

export type TopicHierarchyEdges = {
  parent_ids: string[]
  parent_total: number
  child_ids: string[]
  child_total: number
}

// Fill from the primary so a lagging replica cannot repopulate an evicted entry.
const readEdges = caches.topic_hierarchy.cacheGetByAnyBatch<TopicHierarchyEdges>(async ids => {
  const { rows } = await write<TopicHierarchyEdges & { id: string }>(
    sql`/* getTopicHierarchyEdgesBatch */
    SELECT requested.id,
      ARRAY(SELECT r.object_id FROM relation__topic__parent__topic r
        JOIN topics t ON t.id = r.object_id
        WHERE r.subject_id = requested.id AND r.deleted_at IS NULL
          AND t.deleted_at IS NULL AND t.merged_into_topic_id IS NULL
        ORDER BY r.object_id LIMIT ${TOPIC_HIERARCHY_CACHED_IDS}) AS parent_ids,
      (SELECT count(*)::integer FROM relation__topic__parent__topic r
        JOIN topics t ON t.id = r.object_id
        WHERE r.subject_id = requested.id AND r.deleted_at IS NULL
          AND t.deleted_at IS NULL AND t.merged_into_topic_id IS NULL) AS parent_total,
      ARRAY(SELECT r.subject_id FROM relation__topic__parent__topic r
        JOIN topics t ON t.id = r.subject_id
        WHERE r.object_id = requested.id AND r.deleted_at IS NULL
          AND t.deleted_at IS NULL AND t.merged_into_topic_id IS NULL
        ORDER BY r.subject_id LIMIT ${TOPIC_HIERARCHY_CACHED_IDS}) AS child_ids,
      (SELECT count(*)::integer FROM relation__topic__parent__topic r
        JOIN topics t ON t.id = r.subject_id
        WHERE r.object_id = requested.id AND r.deleted_at IS NULL
          AND t.deleted_at IS NULL AND t.merged_into_topic_id IS NULL) AS child_total
    FROM unnest(${ids}::uuid[]) AS requested(id)`,
  )
  const byId = new Map(rows.map(({ id, ...edges }) => [id, edges]))
  return ids.map(id => byId.get(id) ?? null)
})

/** A topic's live parent and child ids and totals, shared by every viewer. */
export async function getTopicHierarchyEdgesCached(topicId: string): Promise<TopicHierarchyEdges> {
  const [edges] = await readEdges([topicId])
  return edges!
}

/**
 * For a write that shows or hides a topic (soft delete, revival): every topic sharing an edge with
 * it lists and counts it differently. Call after the write commits. Soft-deleted edges are
 * included, which only evicts more.
 */
export async function evictTopicHierarchyNeighbors(topicId: string): Promise<void> {
  const pageSize = getTopicsWorkLimit('hierarchy_neighbor_eviction_page_size')
  async function evictPage(after: string | null): Promise<void> {
    const { rows } = await write<{ id: string }>(
      sql`/* getTopicHierarchyNeighborPage */
      SELECT neighbor.id FROM (
        (SELECT object_id AS id FROM relation__topic__parent__topic
          WHERE subject_id = ${topicId} AND (${after}::uuid IS NULL OR object_id > ${after}::uuid)
          ORDER BY object_id LIMIT ${pageSize})
        UNION
        (SELECT subject_id AS id FROM relation__topic__parent__topic
          WHERE object_id = ${topicId} AND (${after}::uuid IS NULL OR subject_id > ${after}::uuid)
          ORDER BY subject_id LIMIT ${pageSize})
      ) neighbor
      ORDER BY neighbor.id LIMIT ${pageSize}`,
    )
    await invalidate.topic_hierarchy(topicId, ...rows.map(row => row.id))
    if (rows.length === pageSize) await evictPage(rows.at(-1)!.id)
  }
  await evictPage(null)
}
