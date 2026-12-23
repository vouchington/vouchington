import { streamRelationList } from '@/components/users/relation-first-page'
import { requireCurrentUser } from '@/lib/auth/require-current-user'
import { bookmarkRouteConfigData } from '@/lib/bookmark-route-config-data'
import { translatedNoIndexMetadata } from '@/lib/seo/translated-metadata'
import { BookmarkPageHeader } from '@/components/my/bookmark-page-header'
import { UserUserRelationRoute } from '@/components/users/user-user-relation-route'

export const dynamic = 'force-dynamic'
export const generateMetadata = translatedNoIndexMetadata(
  bookmarkRouteConfigData['users/following'].title,
)

export default async function MyUsersFollowingPage() {
  const currentUser = await requireCurrentUser()
  return (
    <div
      className='space-y-6'
      data-pw='my-users-following-page'
    >
      <BookmarkPageHeader routeKey='users/following' />
      {streamRelationList(
        <UserUserRelationRoute
          idOrUsername={currentUser.id}
          listType='following'
          emptyTitle='No followed users'
          emptyDescription='You are not following anyone yet.'
        />,
      )}
    </div>
  )
}
