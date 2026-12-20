import { indexById } from '@modules/utils'
import { attachTopicProvenance } from '@services/content-provenance'
import { getTopicMetricsByAnyCachedBatch } from '@services/entity-fetch'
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
  // List destinations use public counts for every viewer. Only the root redirect
  // checks viewer-specific visibility.
  const topics = Promise.all([labeled, metrics]).then(([rows, counts]) => {
    const byId = indexById(counts)
    return rows.map(topic =>
      topic ? { ...topic, default_subpage: getDefaultTopicSubpage(byId[topic.id], topic) } : null,
    )
  })
  return { topics, metrics }
}
