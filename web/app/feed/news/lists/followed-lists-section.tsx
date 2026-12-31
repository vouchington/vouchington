import { loadVisibleFeed } from './load-visible-feed'
import { FollowedListsFeed } from './followed-lists-feed'
import { getFollowedFeed } from '@/lib/api/server/lists'
import { readerEmptyPageLimit } from '@/lib/reader-empty-page-limit'

export async function FollowedListsSection() {
  const maxPages = readerEmptyPageLimit(process.env.READER_EMPTY_PAGE_LIMIT)
  const page = await loadVisibleFeed(getFollowedFeed, undefined, maxPages)
  return (
    <FollowedListsFeed
      initialData={page}
      maxPages={maxPages}
    />
  )
}
