import { headers } from 'next/headers'
import { SessionSuspense } from '@/components/shared/session-suspense'
import { getCurrentUser } from '@/lib/auth/get-current-user'
import { getUserRssFeedItemsCollection } from '@/lib/api/server/rss-feed-items'
import { hasGlobalPrivacyControlHeader } from '@/lib/privacy/global-privacy-control'
import { NewsHistoryList, PublishNewsHistory, SessionNewsHistory } from './news-history-slot'
import { projectNewsHistory, NEWS_HISTORY_LIMIT } from './news-history'

// Keep the options stable for the server helper’s request-scoped React cache.
const historyOptions = { mediaType: 'article', limit: NEWS_HISTORY_LIMIT }

export async function NewsHistory({ inline = false }: { inline?: boolean } = {}) {
  const user = await getCurrentUser()
  if (hasGlobalPrivacyControlHeader(await headers())) return null
  if (!user) return <SessionNewsHistory />
  const history = await getUserRssFeedItemsCollection(user.id, 'viewed', historyOptions).catch(
    () => null,
  )
  const items = projectNewsHistory(history?.results ?? [])
  return inline ? (
    <NewsHistoryList
      items={items}
      signedIn
    />
  ) : (
    <PublishNewsHistory items={items} />
  )
}

export function RecentlyViewedAside({ inline = false }: { inline?: boolean }) {
  return (
    <SessionSuspense>
      <NewsHistory inline={inline} />
    </SessionSuspense>
  )
}
