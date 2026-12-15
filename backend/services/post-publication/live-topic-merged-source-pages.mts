import { write } from '@data-stores/psql'
import { listTopicRedirectSourcesPage } from '../topics/redirect-source-pages.mts'
import { getPostPublicationWorkLimit } from './work-limits.mts'

/** Invalidation includes redirected and deleted identities; they confer no live authority. */
export async function listLiveTopicMergedSourcesPage(topicId: string, afterId: string | null) {
  const limit = getPostPublicationWorkLimit('capture_batch_size')
  const { rows, cursor } = await listTopicRedirectSourcesPage(write, topicId, afterId, limit)
  return {
    ids: rows.map(row => row.id),
    slugs: rows.map(row => row.slug),
    cursor,
  }
}
