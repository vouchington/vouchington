import { FollowedListsSection } from './followed-lists-section'
import { FeedTopSection } from '@/components/feed/feed-top-section'
import { RssFeedItemModal } from '@/components/rss-feed-items/rss-feed-item-modal'
import { requireCurrentUser } from '@/lib/auth/require-current-user'
import { getTranslations } from '@/lib/i18n/get-translations'
import { createNoIndexMetadata } from '@/lib/seo/metadata'
import { SessionSuspense } from '@/components/shared/session-suspense'
import { Skeleton } from '@/components/ui/skeleton'

export const dynamic = 'force-dynamic'
const LIST_SKELETON_ROWS = ['one', 'two', 'three', 'four', 'five']

export async function generateMetadata() {
  const t = await getTranslations()
  return createNoIndexMetadata(t('shared.commandSearch.groups.lists'))
}

function ListsFeedSkeleton() {
  return (
    <div
      aria-hidden
      className='space-y-4'
    >
      {LIST_SKELETON_ROWS.map(row => (
        <div
          key={row}
          className='space-y-2'
        >
          <Skeleton className='h-4 w-24' />
          <Skeleton className='h-20 w-full' />
        </div>
      ))}
    </div>
  )
}

export default async function FollowedListsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  await requireCurrentUser()
  return (
    <div className='space-y-4'>
      <FeedTopSection
        category='news'
        activeFilterPath='/feed/news/lists'
        filters={null}
        viewToggle={null}
      />
      <SessionSuspense fallback={<ListsFeedSkeleton />}>
        <FollowedListsSection />
      </SessionSuspense>
      <RssFeedItemModal
        pathname='/feed/news/lists'
        searchParams={await searchParams}
      />
    </div>
  )
}
