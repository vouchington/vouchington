import { loadVisibleFeed } from './load-visible-feed'
import { FollowedListsFeed } from './followed-lists-feed'
import { getFollowedFeed } from '@/lib/api/server/lists'
import { readerEmptyPageLimit } from '@/lib/reader-empty-page-limit'
import { readerPageSize } from '@/lib/reader-page-size'
import { HackerNewsConfigProvider } from '@/components/hacker-news/hacker-news-config-provider'
import { getHackerNewsConfig } from '@/lib/api/server/hacker-news-config'

export async function FollowedListsSection({
  inline,
  children,
}: {
  inline: boolean
  children?: React.ReactNode
}) {
  const maxPages = readerEmptyPageLimit(process.env.READER_EMPTY_PAGE_LIMIT)
  const limit = readerPageSize(inline)
  const [page, config] = await Promise.all([
    loadVisibleFeed(after => getFollowedFeed(after, limit, inline), undefined, maxPages, inline),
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
