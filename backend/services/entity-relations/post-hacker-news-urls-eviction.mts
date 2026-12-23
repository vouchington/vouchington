import { registerPostCommitAction, type QueryExecutor } from '@data-stores/psql'
import { invalidate } from '@services/entity-cache/invalidate'

/** A related URL change can change a post's Hacker News URL selection; evict after the commit. */
export function evictPostHackerNewsUrlsAfterCommit(
  query: QueryExecutor,
  postIds: readonly string[],
): void {
  if (postIds.length === 0) return
  registerPostCommitAction(query, () => invalidate.post_hacker_news_urls(...new Set(postIds)))
}
