import { streamRelationList } from '@/components/users/relation-first-page'
export const dynamic = 'force-dynamic'

import { requireCurrentUser } from '@/lib/auth/require-current-user'
import { translatedNoIndexMetadata } from '@/lib/seo/translated-metadata'
import { UserUserRelationRoute } from '@/components/users/user-relation-route-pages'
import { USER_RELATION_ACTIONS } from '@/components/users/user-relation-actions'

export const generateMetadata = translatedNoIndexMetadata(
  'shared.pageTitle.dismissedUserRecommendations',
)

export default async function FindFriendsDismissedPage() {
  const currentUser = await requireCurrentUser()
  return (
    <div
      className='space-y-6'
      data-pw='find-friends-dismissed-page'
    >
      {streamRelationList(
        <UserUserRelationRoute
          idOrUsername={currentUser.id}
          listType='dismissed-recommendations'
          emptyTitle='No dismissed user recommendations'
          emptyDescription='You have not dismissed any user recommendations yet.'
          relationAction={USER_RELATION_ACTIONS.user.dismissed}
        />,
      )}
    </div>
  )
}
