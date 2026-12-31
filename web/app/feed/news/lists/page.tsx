import { loadVisibleFeed } from './load-visible-feed'
import { FollowedListsFeed } from './followed-lists-feed'
import { FeedTopSection } from '@/components/feed/feed-top-section'
import { getFollowedFeed } from '@/lib/api/server/lists'
import { requireCurrentUser } from '@/lib/auth/require-current-user'
import { getTranslations } from '@/lib/i18n/get-translations'
import { createNoIndexMetadata } from '@/lib/seo/metadata'
import { readerEmptyPageLimit } from '@/lib/reader-empty-page-limit'

export const dynamic = 'force-dynamic'

export async function generateMetadata() {
  const t = await getTranslations()
  return createNoIndexMetadata(t('shared.commandSearch.groups.lists'))
}

export default async function FollowedListsPage() {
  await requireCurrentUser()
  const maxPages = readerEmptyPageLimit(process.env.READER_EMPTY_PAGE_LIMIT)
  const page = await loadVisibleFeed(getFollowedFeed, undefined, maxPages)
  return (
    <div className='space-y-4'>
      <FeedTopSection
        category='news'
        activeFilterPath='/feed/news/lists'
        filters={null}
        viewToggle={null}
      />
      <FollowedListsFeed
        initialData={page}
        maxPages={maxPages}
      />
    </div>
  )
}
