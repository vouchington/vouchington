import Link from 'next/link'
import { loadVisibleFeed } from './load-visible-feed'
import { FeedTopSection } from '@/components/feed/feed-top-section'
import { ListItemRow } from '@/components/lists/list-item-row'
import { getFollowedFeed } from '@/lib/api/server/lists'
import { requireCurrentUser } from '@/lib/auth/require-current-user'
import { getTranslations } from '@/lib/i18n/get-translations'
import { listHref } from '@/lib/links/entity-href'
import { createNoIndexMetadata } from '@/lib/seo/metadata'

export const dynamic = 'force-dynamic'

export async function generateMetadata() {
  const t = await getTranslations()
  return createNoIndexMetadata(t('shared.commandSearch.groups.lists'))
}

export default async function FollowedListsPage({
  searchParams,
}: {
  searchParams: Promise<{ after?: string }>
}) {
  await requireCurrentUser()
  const { after } = await searchParams
  const [t, page] = await Promise.all([getTranslations(), loadVisibleFeed(getFollowedFeed, after)])
  const { has_next_page, end_cursor } = page.page_info
  return (
    <div className='space-y-4'>
      <FeedTopSection
        category='news'
        activeFilterPath='/feed/news/lists'
        filters={null}
        viewToggle={null}
      />
      {page.results.length === 0 && !(has_next_page && end_cursor) && (
        <p>{t('extracted.communities.communityListItemsList.noItemsYet_2e5bdbbd')}</p>
      )}
      {page.results.map(({ id }) => {
        const item = page.list_items[id]
        if (!item) return null
        return (
          <div
            key={id}
            className='space-y-1'
          >
            <Link
              className='text-sm underline'
              href={listHref(item.list_id)}
            >
              {item.list_name}
            </Link>
            <Link
              className='block hover:underline'
              href={item.path}
            >
              <ListItemRow item={item} />
            </Link>
          </div>
        )
      })}
      {has_next_page && end_cursor && (
        <Link
          prefetch={false}
          href={{ pathname: '/feed/news/lists', query: { after: end_cursor } }}
        >
          {t('extracted.shared.paginatedListFooter.loadMore_ac8991ef')}
        </Link>
      )}
    </div>
  )
}
