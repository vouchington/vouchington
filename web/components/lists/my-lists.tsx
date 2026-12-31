'use client'

import Link from 'next/link'
import { ProvenanceBadges } from '@/components/provenance/provenance-badges'
import { InfiniteScroll } from '@/components/shared/infinite-scroll'
import { usePaginatedList } from '@/hooks/use-paginated-list'
import { useTranslations } from '@/lib/i18n/use-translations'
import { listHref } from '@/lib/links/entity-href'
import type { List, ListsSearchResponseBody } from '@/types/api-responses'

type MyList = Pick<List, 'id' | 'name' | 'description' | 'provenance' | 'staff_provenance'>
type MyListsPage = Pick<ListsSearchResponseBody, 'results' | 'page_info'> & {
  lists: Record<string, MyList>
}

const NO_PARAMS = {}

/** The member's lists, newest first, with older ones loaded while scrolling. */
export function MyLists({
  initialData,
  followedLists,
}: {
  initialData: MyListsPage
  followedLists: Array<Pick<List, 'id' | 'name' | 'description'>>
}) {
  const t = useTranslations()
  const { pages, hasNextPage, endCursor, loadMore, loadingMore, fetchError, clearError, resetKey } =
    usePaginatedList(initialData, '/api/v1/lists', NO_PARAMS)
  const lists = [
    ...new Map(
      pages.flatMap(page =>
        page.results.flatMap(({ id }) => {
          const list = page.lists[id]
          return list ? [[id, list] as const] : []
        }),
      ),
    ).values(),
  ]
  return (
    <div className='space-y-6'>
      {followedLists.length > 0 && (
        <section
          aria-labelledby='followed-lists-heading'
          data-pw='followed-lists'
        >
          <h2
            id='followed-lists-heading'
            className='mb-2 text-lg font-semibold'
          >
            {t('extracted.lists.myLists.listsYouFollow')}
          </h2>
          <ul className='wrap-anywhere space-y-2'>
            {followedLists.map(list => (
              <li
                key={list.id}
                data-pw='followed-list-row'
              >
                <Link
                  href={listHref(list)}
                  className='font-medium hover:underline'
                >
                  {list.name}
                </Link>
                {list.description && (
                  <p className='text-sm text-muted-foreground'>{list.description}</p>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
      <InfiniteScroll
        hasNextPage={hasNextPage}
        endCursor={endCursor}
        onLoadMore={loadMore}
        loadingMore={loadingMore}
        fetchError={fetchError}
        clearError={clearError}
        resetKey={resetKey}
        itemCount={lists.length}
        emptyState={
          followedLists.length > 0 ? null : (
            <p
              className='text-muted-foreground'
              data-pw='my-lists-empty'
            >
              {t('extracted.lists.page.youHaveNoListsYet_7ef3cbb9')}
            </p>
          )
        }
      >
        <ul className='wrap-anywhere space-y-2'>
          {lists.map(list => (
            <li
              key={list.id}
              data-pw='my-list-row'
            >
              <div className='flex flex-wrap items-center gap-2'>
                <Link
                  href={listHref(list)}
                  data-pw='my-list-item'
                  className='font-medium hover:underline'
                >
                  {list.name}
                </Link>
                <ProvenanceBadges
                  testIdPrefix='list'
                  provenance={list.provenance}
                  staffProvenance={list.staff_provenance}
                />
              </div>
              {list.description && (
                <p className='text-sm text-muted-foreground'>{list.description}</p>
              )}
            </li>
          ))}
        </ul>
      </InfiniteScroll>
    </div>
  )
}
