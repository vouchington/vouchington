import { Suspense } from 'react'
import { headers } from 'next/headers'
import { getCurrentUser } from '@/lib/auth/get-current-user'
import { getUserRssFeedItemsCollection } from '@/lib/api/server/rss-feed-items'
import { hasGlobalPrivacyControlHeader } from '@/lib/privacy/global-privacy-control'
import { NewsHistoryList, PublishNewsHistory, SessionNewsHistory } from './news-history-slot'
import { projectNewsHistory, NEWS_HISTORY_LIMIT } from './news-history'

// Keep the options stable for the server helper’s request-scoped React cache.
const historyOptions = { mediaType: 'article', limit: NEWS_HISTORY_LIMIT }

export async function NewsHistory({ inline = false }: { inline?: boolean } = {}) {
  const user = await getCurrentUser()
  if (!user) return <SessionNewsHistory />
  if (hasGlobalPrivacyControlHeader(await headers())) return null
  const history = await getUserRssFeedItemsCollection(user.id, 'viewed', historyOptions).catch(
    () => null,
  )
  if (!history?.results.length) return null
  const items = projectNewsHistory(history.results)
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
    <Suspense fallback={null}>
      <NewsHistory inline={inline} />
    </Suspense>
  )
}
