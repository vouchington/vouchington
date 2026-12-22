import { requireCurrentUser } from '@/lib/auth/require-current-user'
import { BookmarkPageHeader } from '@/components/my/bookmark-page-header'
import { RssBookmarkTypeFilter } from '@/components/my/rss-bookmark-type-filter'
import { UserSavedRssFeedItemsRoute } from '@/components/users/user-relation-route-pages'
import { bookmarkRouteConfigData } from '@/lib/bookmark-route-config-data'
import { translatedNoIndexMetadata } from '@/lib/seo/translated-metadata'

export const dynamic = 'force-dynamic'
export const generateMetadata = translatedNoIndexMetadata(
  bookmarkRouteConfigData['videos/saved'].title,
)

interface PageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

export default async function MyVideosSavedPage({ searchParams: searchParamsPromise }: PageProps) {
  const currentUser = await requireCurrentUser()
  const searchParams = await searchParamsPromise

  return (
    <div
      className='space-y-6'
      data-pw='my-videos-saved-page'
    >
      <BookmarkPageHeader routeKey='videos/saved' />
      <RssBookmarkTypeFilter listType='saved' />
      <UserSavedRssFeedItemsRoute
        idOrUsername={currentUser.id}
        searchParams={searchParams}
        mediaType='video'
        modalPathname='/my/videos/saved'
      />
    </div>
  )
}
