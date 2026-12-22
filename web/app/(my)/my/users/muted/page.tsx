import { streamRelationList } from '@/components/users/relation-first-page'
import { requireCurrentUser } from '@/lib/auth/require-current-user'
import { bookmarkRouteConfigData } from '@/lib/bookmark-route-config-data'
import { translatedNoIndexMetadata } from '@/lib/seo/translated-metadata'
import { BookmarkPageHeader } from '@/components/my/bookmark-page-header'
import { UserUserRelationRoute } from '@/components/users/user-relation-route-pages'
import { USER_RELATION_ACTIONS } from '@/components/users/user-relation-actions'

export const dynamic = 'force-dynamic'
export const generateMetadata = translatedNoIndexMetadata(
  bookmarkRouteConfigData['users/muted'].title,
)

export default async function MyUsersMutedPage() {
  const currentUser = await requireCurrentUser()
  return (
    <div
      className='space-y-6'
      data-pw='my-users-muted-page'
    >
      <BookmarkPageHeader routeKey='users/muted' />
      {streamRelationList(
        <UserUserRelationRoute
          idOrUsername={currentUser.id}
          listType='muted'
          emptyTitle='No muted users'
          emptyDescription='You have not muted any users yet.'
          relationAction={USER_RELATION_ACTIONS.user.muted}
        />,
      )}
    </div>
  )
}
