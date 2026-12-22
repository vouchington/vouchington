import { requireCurrentUser } from '@/lib/auth/require-current-user'
import { BookmarkPageHeader } from '@/components/my/bookmark-page-header'
import { bookmarkRouteConfigData } from '@/lib/bookmark-route-config-data'
import { translatedNoIndexMetadata } from '@/lib/seo/translated-metadata'
import { UserRssFeedRelationRoute } from '@/components/users/user-relation-route-pages'

export const dynamic = 'force-dynamic'
export const generateMetadata = translatedNoIndexMetadata(
  bookmarkRouteConfigData['channels/muted'].title,
)

export default async function MyChannelsMutedPage() {
  const currentUser = await requireCurrentUser()

  return (
    <div
      className='space-y-6'
      data-pw='my-channels-muted-page'
    >
      <BookmarkPageHeader routeKey='channels/muted' />
      <UserRssFeedRelationRoute
        idOrUsername={currentUser.id}
        listType='muted'
        feedType='video'
        emptyTitle='No muted channels'
        emptyDescription='There are no muted channels to show.'
      />
    </div>
  )
}
