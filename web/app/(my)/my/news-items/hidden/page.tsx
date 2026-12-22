import { requireCurrentUser } from '@/lib/auth/require-current-user'
import { BookmarkPageHeader } from '@/components/my/bookmark-page-header'
import { RssBookmarkTypeFilter } from '@/components/my/rss-bookmark-type-filter'
import { UserHiddenRssFeedItemsRoute } from '@/components/users/user-relation-route-pages'
import { bookmarkRouteConfigData } from '@/lib/bookmark-route-config-data'
import { translatedNoIndexMetadata } from '@/lib/seo/translated-metadata'

export const dynamic = 'force-dynamic'
export const generateMetadata = translatedNoIndexMetadata(
  bookmarkRouteConfigData['news-items/hidden'].title,
)

interface PageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

export default async function MyNewsItemsHiddenPage({
  searchParams: searchParamsPromise,
}: PageProps) {
  const currentUser = await requireCurrentUser()
  const searchParams = await searchParamsPromise

  return (
    <div
      className='space-y-6'
      data-pw='my-news-items-hidden-page'
    >
      <BookmarkPageHeader routeKey='news-items/hidden' />
      <RssBookmarkTypeFilter listType='hidden' />
      <UserHiddenRssFeedItemsRoute
        idOrUsername={currentUser.id}
        searchParams={searchParams}
        mediaType='article'
        showHeading={false}
        modalPathname='/my/news-items/hidden'
      />
    </div>
  )
}
