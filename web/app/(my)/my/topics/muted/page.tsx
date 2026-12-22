import { requireCurrentUser } from '@/lib/auth/require-current-user'
import { bookmarkRouteConfigData } from '@/lib/bookmark-route-config-data'
import { translatedNoIndexMetadata } from '@/lib/seo/translated-metadata'
import { BookmarkPageHeader } from '@/components/my/bookmark-page-header'
import { UserTopicRelationRoute } from '@/components/users/user-relation-route-pages'
import { USER_RELATION_ACTIONS } from '@/components/users/user-relation-actions'

export const dynamic = 'force-dynamic'
export const generateMetadata = translatedNoIndexMetadata(
  bookmarkRouteConfigData['topics/muted'].title,
)

export default async function MyTopicsMutedPage() {
  const currentUser = await requireCurrentUser()
  return (
    <div
      className='space-y-6'
      data-pw='my-topics-muted-page'
    >
      <BookmarkPageHeader routeKey='topics/muted' />
      <UserTopicRelationRoute
        idOrUsername={currentUser.id}
        listType='muted'
        emptyTitle='No muted topics'
        emptyDescription='You have not muted any topics yet.'
        relationAction={USER_RELATION_ACTIONS.topic.muted}
      />
    </div>
  )
}
