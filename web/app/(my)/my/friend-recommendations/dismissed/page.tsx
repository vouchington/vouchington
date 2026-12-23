import { streamRelationList } from '@/components/users/relation-first-page'
export const dynamic = 'force-dynamic'

import { getTranslations } from '@/lib/i18n/get-translations'
import { requireCurrentUser } from '@/lib/auth/require-current-user'
import { translatedNoIndexMetadata } from '@/lib/seo/translated-metadata'
import { UserUserRelationRoute } from '@/components/users/user-relation-route-pages'
import { USER_RELATION_ACTIONS } from '@/components/users/user-relation-actions'

export const generateMetadata = translatedNoIndexMetadata(
  'shared.pageTitle.dismissedUserRecommendations',
)

export default async function FindFriendsDismissedPage() {
  const [t, currentUser] = await Promise.all([getTranslations(), requireCurrentUser()])
  return (
    <div
      className='space-y-6'
      data-pw='find-friends-dismissed-page'
    >
      {streamRelationList(
        <UserUserRelationRoute
          idOrUsername={currentUser.id}
          listType='dismissed-recommendations'
          emptyTitle={t('shared.emptyList.dismissedUsers')}
          emptyDescription={t('shared.emptyList.dismissedUsersHint')}
          relationAction={USER_RELATION_ACTIONS.user.dismissed}
        />,
      )}
    </div>
  )
}
