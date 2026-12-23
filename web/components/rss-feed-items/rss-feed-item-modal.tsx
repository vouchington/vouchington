import type { NewsCommunityDiscussionTarget } from '@/components/news/community-discussion-types'
import { parseRssItemId, RSS_ITEM_PARAM } from '@/lib/rss-item-modal'
import { SessionSuspense } from '@/components/shared/session-suspense'
import { RssItemNavigation, RssItemRoute } from './rss-item-navigation'
import { renderItem } from './render-rss-item'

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
  async function loadItemAction(id: string) {
    'use server'
    if (typeof id !== 'string') return null
    return renderItem(id, closeUrl, communityDiscussionTarget)
  }
  const content = await renderItem(initial.id, closeUrl, communityDiscussionTarget)
  if (!content) return null
  return (
    <SessionSuspense>
      <RssItemRoute>
        <RssItemNavigation
          key={initial.id}
          loadItemAction={loadItemAction}
        >
          {content}
        </RssItemNavigation>
      </RssItemRoute>
    </SessionSuspense>
  )
}
