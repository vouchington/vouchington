import { createSearchCache } from '@services/entity-cache/search-cache'
import type { PrivateUser } from '@services/users/types'
import { getRssFeedItemByIdCachedBatch } from '@services/entity-fetch'
import { getPostIdsByUrlIds } from '@services/posts/search/get-posts-by-url-ids'
import { getAnonymousPostRowsByIdsCached } from '@services/posts/anonymous-snapshot'

export const getRelatedIdsCached = createSearchCache(
  'news_related_posts_anon',
  ({ urlIds }: { urlIds: string[] }) => getPostIdsByUrlIds(null, urlIds),
)

/** The URL lookup starts with the items; the whole result waits for the story post lookup. */
export async function loadNewsRelatedPosts(
  currentUser: PrivateUser | null,
  itemsPromise: ReturnType<typeof getRssFeedItemByIdCachedBatch>,
  storyPostIdsPromise: Promise<Record<string, string>>,
) {
  const relatedByUrlIdPromise = itemsPromise.then(
    async (items): Promise<Record<string, string[]>> => {
      const urlIds = [...new Set(items.flatMap(item => (item?.url?.id ? [item.url.id] : [])))]
      if (!currentUser) return getRelatedIdsCached({ urlIds })
      return urlIds.length === 0 ? {} : getPostIdsByUrlIds(currentUser, urlIds)
    },
  )
  const [related_posts_by_url_id, storyPostIds] = await Promise.all([
    relatedByUrlIdPromise,
    storyPostIdsPromise,
  ])
  const postIds = [
    ...new Set([...Object.values(related_posts_by_url_id).flat(), ...Object.values(storyPostIds)]),
  ]
  if (currentUser)
    return { related_posts_by_url_id, story_post_ids: storyPostIds, postIds, anonymousPosts: null }
  const rows = await getAnonymousPostRowsByIdsCached(postIds, 'discovery')
  const anonymousPosts = rows.flatMap(row => (row.post ? [row.post] : []))
  const visibleIds = new Set(anonymousPosts.map(post => post.id))
  return {
    story_post_ids: Object.fromEntries(
      Object.entries(storyPostIds).filter(([, postId]) => visibleIds.has(postId)),
    ),
    related_posts_by_url_id: Object.fromEntries(
      Object.entries(related_posts_by_url_id).map(([urlId, ids]) => [
        urlId,
        ids.filter(id => visibleIds.has(id)),
      ]),
    ),
    postIds: postIds.filter(id => visibleIds.has(id)),
    anonymousPosts,
  }
}
