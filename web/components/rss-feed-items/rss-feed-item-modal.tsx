import type { NewsCommunityDiscussionTarget } from '@/components/news/community-discussion-types'
import { parseRssItemId, RSS_ITEM_PARAM } from '@/lib/rss-item-modal'
import { SessionSuspense } from '@/components/shared/session-suspense'
import { RssItemNavigation, RssItemRoute } from './rss-item-navigation'
import { getRssFeedItem } from '@/lib/api/server'
import RssFeedItemFollowContext from './rss-feed-item-follow-context'

type SearchParams = Record<string, string | string[] | undefined>

const getStringValue = (value: string | string[] | undefined): string | undefined =>
  Array.isArray(value) ? value[0] : value
function toUrlSearchParams(searchParams: SearchParams): URLSearchParams {
  const nextSearchParams = new URLSearchParams()
  for (const [key, value] of Object.entries(searchParams)) {
    if (value === undefined) continue
    if (Array.isArray(value)) {
      value.forEach(entry => nextSearchParams.append(key, entry))
      continue
    }
    nextSearchParams.set(key, value)
  }
  return nextSearchParams
}
function buildModalUrl(pathname: string, searchParams: SearchParams): string {
  const nextSearchParams = toUrlSearchParams(searchParams)
  nextSearchParams.delete(RSS_ITEM_PARAM)
  const query = nextSearchParams.toString()
  return query ? `${pathname}?${query}` : pathname
}
export async function RssFeedItemModal({
  pathname,
  searchParams,
  communityDiscussionTarget,
}: {
  pathname: string
  searchParams: SearchParams
  communityDiscussionTarget?: NewsCommunityDiscussionTarget
}) {
  const initial = parseRssItemId(getStringValue(searchParams[RSS_ITEM_PARAM]))
  if (!initial) return null
  const closeUrl = buildModalUrl(pathname, searchParams)
  const response = await getRssFeedItem(initial.id)
  if (!response) return null
  return (
    <SessionSuspense>
      <RssItemRoute>
        <RssItemNavigation
          key={initial.id}
          initialResponse={response}
          closeUrl={closeUrl}
          communityDiscussionTarget={communityDiscussionTarget}
        >
          <SessionSuspense>
            <RssFeedItemFollowContext id={initial.id} />
          </SessionSuspense>
        </RssItemNavigation>
      </RssItemRoute>
    </SessionSuspense>
  )
}
