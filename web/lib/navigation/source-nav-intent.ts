import { cache } from 'react'
import { getTopic } from '@/lib/api/server'
import { getRssFeeds } from '@/lib/api/server/rss-feeds'
import { sourceFeedNav } from './intents/feed-type-nav'
import type { NavIntentOverride } from './intents/nav-intent-context'

// A source's section depends on its feed type, so the root layout reads the feeds the source page
// reads. `cache` matches arguments by identity: both callers must pass the topic id through these.
export const getDescendantRssFeeds = cache((topicId: string) =>
  getRssFeeds({
    searchParams: { topic: topicId, include_descendants: true, enabled: true, limit: 1 },
  }),
)
export const getOwnRssFeeds = cache((topicId: string) =>
  getRssFeeds({ searchParams: { topic: topicId, limit: 1 } }),
)

/**
 * The sidebar section of a `/source/<id>` request, from the source's feed type, so that the server
 * HTML already has it. It shares the source page's own reads through React `cache`. Resolves null,
 * leaving the section to the pathname, on other paths and for a source the page will not render.
 */
export async function loadSourceNavIntent(pathname: string): Promise<NavIntentOverride | null> {
  const id = /^\/source\/([^/]+)/.exec(pathname)?.[1]
  if (!id) return null
  try {
    const topicData = await getTopic(id)
    if (!topicData || topicData.topic_redirect || topicData.topic.topic_type !== 'rss_feed') {
      return null
    }
    const ownFeeds = getOwnRssFeeds(topicData.topic.id)
    // Started here so the page, which always reads both, finds it already in flight. Only a source
    // with no feed of its own waits for it. A failed read then counts as no feed here; the page does
    // the same when it streams, and otherwise fails.
    const descendantFeeds = getDescendantRssFeeds(topicData.topic.id).catch(() => null)
    const ownFeed = (await ownFeeds).results[0]
    const descendantFeed = ownFeed ? undefined : (await descendantFeeds)?.results[0]
    const { intent } = sourceFeedNav(ownFeed, descendantFeed)
    return { pathname: `/source/${id}`, intent }
  } catch {
    // The page awaits the same reads and owns their errors; the root layout must still render.
    return null
  }
}
