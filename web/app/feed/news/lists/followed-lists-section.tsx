import { loadVisibleFeed } from './load-visible-feed'
import { FollowedListsFeed } from './followed-lists-feed'
import { getFollowedFeed } from '@/lib/api/server/lists'
import { getReaderLimits } from '@/lib/reader-page-size'
import { HackerNewsConfigProvider } from '@/components/hacker-news/hacker-news-config-provider'
import { getHackerNewsConfig } from '@/lib/api/server/hacker-news-config'

export async function FollowedListsSection({
  inline,
  children,
}: {
  inline: boolean
  children?: React.ReactNode
}) {
  const limits = await getReaderLimits()
  const maxPages = limits.empty_page_limit
  const limit = inline ? limits.inline_page_size : limits.compact_page_size
  const [page, config] = await Promise.all([
    loadVisibleFeed(after => getFollowedFeed(after, limit), undefined, maxPages),
    getHackerNewsConfig(),
  ])
  return (
    <HackerNewsConfigProvider initialConfig={config}>
      <FollowedListsFeed
        initialData={page}
        maxPages={maxPages}
        limit={limit}
        inline={inline}
      >
        {children}
      </FollowedListsFeed>
    </HackerNewsConfigProvider>
  )
}
