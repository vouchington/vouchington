import { searchRssFeedsCached } from '@services/entity-fetch/rss-feeds'
import { searchPublicLists } from '@services/lists/search-public'
import { getPaginationLimits } from '@services/pagination'
import { searchRssFeeds } from '@services/rss-feeds/search'
import { searchDiscoverableUsers } from '@services/users/search-discoverable'
import type {
  OmnisearchList,
  OmnisearchOptions,
  OmnisearchPerson,
  OmnisearchSource,
} from './omnisearch-types.mts'

/** People are found by username, and only by a signed-in viewer, like `GET /api/v1/users?q=`. */
export async function searchPeopleVertical(
  options: OmnisearchOptions,
): Promise<OmnisearchPerson[]> {
  const { currentUser, textSearchQuery, hashtagTopicIds, hashtagAliasIds, limit } = options
  if (!currentUser || !textSearchQuery) return []
  if (options.hasUnknownHashtag || hashtagTopicIds?.length || hashtagAliasIds?.length) return []
  return searchDiscoverableUsers(textSearchQuery.trim().replace(/^@/, ''), {
    limit: limit ?? getPaginationLimits(3).default,
    viewerId: currentUser.id,
  })
}

/** Only enabled, discoverable sources of types the viewer has not muted. `/sources` also lists undiscoverable ones. */
export async function searchSourcesVertical(
  options: OmnisearchOptions,
): Promise<OmnisearchSource[]> {
  const { currentUser, textSearchQuery, hashtagTopicIds, hashtagAliasIds, limit } = options
  if (options.hasUnknownHashtag || hashtagAliasIds?.length) return []
  const params = {
    text_search_query: textSearchQuery,
    hashtag_topic_ids: hashtagTopicIds,
    is_enabled: true,
    discoverable: true,
    limit: limit ?? getPaginationLimits(3).default,
  }
  const feeds = currentUser
    ? await searchRssFeeds({ ...params, current_user_id: currentUser.id })
    : await searchRssFeedsCached(params)
  return feeds.map(({ id, title, feed_type, rss_feed_url, home_page_url, topic }) => ({
    id,
    title,
    feed_type,
    rss_feed_url: { url: rss_feed_url.url },
    home_page_url: home_page_url && { url: home_page_url.url },
    topic: { id: topic.id, name: topic.name, slug: topic.slug, topic_type: topic.topic_type },
  }))
}

/** Not cached on the server, even for signed-out viewers, so a list made private or removed is not read from an old result. */
export async function searchListsVertical(options: OmnisearchOptions): Promise<OmnisearchList[]> {
  const { currentUser, textSearchQuery, hashtagTopicIds, hashtagAliasIds, limit } = options
  if (!textSearchQuery) return []
  if (options.hasUnknownHashtag || hashtagTopicIds?.length || hashtagAliasIds?.length) return []
  return searchPublicLists(textSearchQuery, {
    limit: limit ?? getPaginationLimits(3).default,
    viewerId: currentUser?.id,
  })
}
