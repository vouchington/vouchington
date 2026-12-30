import { repairEntityBloomKeys } from '@services/entity-cache/repair-entity-keys'
import { invalidate } from '@services/entity-cache/invalidate'
import { enqueueCreateTopicEmbedding } from '@queues/gemini-embeddings/enqueues'
import {
  enqueueBackfillCategoriesForTopicAliases,
  enqueueBackfillRssFeedCategoriesForTopicAlias,
} from '@queues/rss-feed-maintenance/enqueues/item-categories'
import { recordCopyrightStaydownExactMatchesForSurfaceOwner } from '@services/copyright-notices/staydown-matches'
import { enqueueLanguageDetection } from '@queues/content-analysis/enqueues'
import { enqueueRefreshTopHashtags } from '@queues/psql/enqueues'

export const processTopicCreated = async ({ id }: { id: string }) => {
  await repairEntityBloomKeys('topics', id)
  await Promise.all([
    invalidate.topics(id),
    recordCopyrightStaydownExactMatchesForSurfaceOwner({ surface: 'topic', ownerId: id }),
  ])
  void enqueueCreateTopicEmbedding(id)
  void enqueueBackfillCategoriesForTopicAliases(id)
  void enqueueBackfillRssFeedCategoriesForTopicAlias(id)
  void enqueueLanguageDetection('topic', id)
  void enqueueRefreshTopHashtags()
}

export const processTopicUpdated = async ({ id }: { id: string; updated_by_id?: string }) => {
  await repairEntityBloomKeys('topics', id)
  await recordCopyrightStaydownExactMatchesForSurfaceOwner({ surface: 'topic', ownerId: id })
  void enqueueCreateTopicEmbedding(id)
  void enqueueBackfillCategoriesForTopicAliases(id)
  void enqueueBackfillRssFeedCategoriesForTopicAlias(id)
  void enqueueLanguageDetection('topic', id)
  void enqueueRefreshTopHashtags()
}

export const processTopicDeleted = async ({ id }: { id: string }) => {
  await invalidate.topics(id)
  void enqueueRefreshTopHashtags()
}
