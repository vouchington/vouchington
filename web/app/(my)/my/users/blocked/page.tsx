import { streamRelationList } from '@/components/users/relation-first-page'
import { getTranslations } from '@/lib/i18n/get-translations'
import { requireCurrentUser } from '@/lib/auth/require-current-user'
import { bookmarkRouteConfigData } from '@/lib/bookmark-route-config-data'
import { translatedNoIndexMetadata } from '@/lib/seo/translated-metadata'
import { BookmarkPageHeader } from '@/components/my/bookmark-page-header'
import { UserUserRelationRoute } from '@/components/users/user-relation-route-pages'
import { USER_RELATION_ACTIONS } from '@/components/users/user-relation-actions'

export const dynamic = 'force-dynamic'
export const generateMetadata = translatedNoIndexMetadata(
  bookmarkRouteConfigData['users/blocked'].title,
)

export default async function MyUsersBlockedPage() {
  const [t, currentUser] = await Promise.all([getTranslations(), requireCurrentUser()])
  return (
    <div
      className='space-y-6'
      data-pw='my-users-blocked-page'
    >
      <BookmarkPageHeader routeKey='users/blocked' />
      {streamRelationList(
        <UserUserRelationRoute
          idOrUsername={currentUser.id}
          listType='blocked'
          emptyTitle={t('shared.emptyList.blockedUsers')}
          emptyDescription={t('shared.emptyList.blockedUsersHint')}
          relationAction={USER_RELATION_ACTIONS.user.blocked}
        />,
      )}
    </div>
  )
}
