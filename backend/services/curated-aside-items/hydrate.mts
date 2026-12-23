import { getCommunityByAnyCachedBatch } from '@services/communities/get-cached'
import { getRssFeedByIdCachedBatch } from '@services/entity-fetch/rss-feeds'
import { getTopicByAnyCachedBatch } from '@services/topics/get-cached'
import type { CuratedAsideEntityData, CuratedAsideItem, CuratedAsideType } from './types.mts'

/**
 * A curated row as Valkey holds it: no entity data, so renames, visibility and deletion come from
 * the entity caches. `is_source_deleted` is here because the feed cache also holds deleted feeds.
 */
export type CachedCuratedRow = Omit<CuratedAsideItem, 'entity_data'> & {
  is_source_deleted: boolean
}

export async function hydrateCuratedItems(
  asideType: CuratedAsideType,
  rows: CachedCuratedRow[],
): Promise<CuratedAsideItem[]> {
  const entityData = await getEntityDataByRow(asideType, rows)
  return rows.map(({ is_source_deleted: _, ...row }, index) => ({
    ...row,
    entity_data: entityData[index] ?? null,
  }))
}

async function getEntityDataByRow(
  asideType: CuratedAsideType,
  rows: CachedCuratedRow[],
): Promise<Array<CuratedAsideEntityData | null>> {
  if (rows.length === 0) return []
  const ids = rows.map(row => row.entity_id)
  if (asideType === 'topic') return getTopicEntityData(ids)
  if (asideType === 'community') return getCommunityEntityData(ids)
  return getSourceEntityData(rows)
}

async function getTopicEntityData(ids: string[]): Promise<Array<CuratedAsideEntityData | null>> {
  const topics = await getTopicByAnyCachedBatch(ids)
  return ids.map((id, index) => {
    const topic = topics[index]
    // A merged topic's id reads as its destination, which this row does not curate.
    if (!topic || topic.id !== id) return null
    const { name, slug, topic_type } = topic
    return { entity_type: 'topic', id, name, slug, topic_type }
  })
}

async function getCommunityEntityData(
  ids: string[],
): Promise<Array<CuratedAsideEntityData | null>> {
  const communities = await getCommunityByAnyCachedBatch(ids)
  return communities.map(community => {
    if (!community || community.archived_at || community.visibility !== 'public') return null
    const { id, name, slug } = community
    return { entity_type: 'community', id, name, slug }
  })
}

async function getSourceEntityData(
  rows: CachedCuratedRow[],
): Promise<Array<CuratedAsideEntityData | null>> {
  const feeds = await getRssFeedByIdCachedBatch(rows.map(row => row.entity_id))
  const topicIds = [...new Set(feeds.flatMap(feed => (feed ? [feed.topic.id] : [])))]
  const topics = await getTopicByAnyCachedBatch(topicIds)
  const topicsById = new Map(topicIds.map((id, index) => [id, topics[index]]))
  return rows.map((row, index) => {
    const feed = feeds[index]
    // A feed whose topic is deleted is unlisted, and the cached feed does not change with it.
    const topic = feed && topicsById.get(feed.topic.id)
    if (row.is_source_deleted || !feed?.is_enabled || !topic) return null
    return {
      entity_type: 'source',
      id: feed.id,
      title: feed.title ?? feed.rss_feed_url.url,
      rss_feed_url: feed.rss_feed_url.url,
      home_page_url: feed.home_page_url?.url ?? null,
      topic_name: topic.name,
    }
  })
}
