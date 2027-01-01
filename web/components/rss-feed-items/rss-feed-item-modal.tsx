import type { ReactNode } from 'react'
import type { NewsCommunityDiscussionTarget } from '@/components/news/community-discussion-types'
import { parseRssItemId, RSS_ITEM_PARAM } from '@/lib/rss-item-modal'
import { SessionSuspense } from '@/components/shared/session-suspense'
import { RssItemRoute } from './rss-item-navigation'
import { getRssFeedItem } from '@/lib/api/server'
import RssFeedItemFollowContext from './rss-feed-item-follow-context'

/**
 * The article modal of a list. The server loads an article only when the page is requested with one
 * in its address. Opening one from the list happens in the browser.
 */
export async function RssFeedItemModal({
  searchParams,
  communityDiscussionTarget,
}: {
  searchParams: Record<string, string | string[] | undefined>
  communityDiscussionTarget?: NewsCommunityDiscussionTarget
}): Promise<ReactNode> {
  const value = searchParams[RSS_ITEM_PARAM]
  const requested = parseRssItemId(Array.isArray(value) ? value[0] : value)
  const response = requested && (await getRssFeedItem(requested.id))
  return (
    <SessionSuspense>
      <RssItemRoute
        initialResponse={response ?? undefined}
        missingId={requested && !response ? requested.id : undefined}
        communityDiscussionTarget={communityDiscussionTarget}
      >
        {response && (
          <SessionSuspense>
            <RssFeedItemFollowContext id={requested.id} />
          </SessionSuspense>
        )}
      </RssItemRoute>
    </SessionSuspense>
  )
}
