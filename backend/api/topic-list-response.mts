import { indexById } from '@modules/utils'
import { attachTopicProvenance } from '@services/content-provenance'
import { getTopicMetricsByAnyCachedBatch } from '@services/entity-fetch'
import { getTopicListViewerCounts } from '@services/topics/metrics'
import type { Topic } from '@services/topics/types'
import type { PrivateUser } from '@services/users/types'
import { getDefaultTopicSubpage } from '@ts-shared/utils/topic-default-subpage'

export function topicListData(
  currentUser: PrivateUser | null | undefined,
  topicIds: string[],
  entities: Promise<(Topic | null)[]>,
) {
  const metrics = getTopicMetricsByAnyCachedBatch(topicIds)
  const labeled = entities.then(topics => attachTopicProvenance(topics, currentUser))
  // Anonymous pages already have public post counts in the metrics cache.
  const viewerCounts =
    currentUser && topicIds.length ? getTopicListViewerCounts(currentUser, topicIds) : undefined
  const topics = Promise.all([labeled, metrics, viewerCounts]).then(([rows, counts, viewer]) => {
    const byId = indexById(counts)
    return rows.map(topic => {
      if (!topic) return null
      const viewer_count = viewer?.get(topic.id)
      const default_subpage = getDefaultTopicSubpage(
        { count: byId[topic.id]?.count, viewer_count },
        topic,
        viewer_count ? viewer_count.experiences > 0 : undefined,
      )
      return { ...topic, default_subpage }
    })
  })
  return { topics, metrics }
}
