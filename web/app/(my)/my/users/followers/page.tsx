import { streamRelationList } from '@/components/users/relation-first-page'
import { getTranslations } from '@/lib/i18n/get-translations'
import { requireCurrentUser } from '@/lib/auth/require-current-user'
import { bookmarkRouteConfigData } from '@/lib/bookmark-route-config-data'
import { translatedNoIndexMetadata } from '@/lib/seo/translated-metadata'
import { BookmarkPageHeader } from '@/components/my/bookmark-page-header'
import { UserUserRelationRoute } from '@/components/users/user-user-relation-route'

export const dynamic = 'force-dynamic'
export const generateMetadata = translatedNoIndexMetadata(
  bookmarkRouteConfigData['users/followers'].title,
)

export default async function MyUsersFollowersPage() {
  const [t, currentUser] = await Promise.all([getTranslations(), requireCurrentUser()])
  return (
    <div
      className='space-y-6'
      data-pw='my-users-followers-page'
    >
      <BookmarkPageHeader routeKey='users/followers' />
      {streamRelationList(
        <UserUserRelationRoute
          idOrUsername={currentUser.id}
          listType='followers'
          emptyTitle={t('shared.emptyList.followers')}
          emptyDescription={t('shared.emptyList.followersHint')}
        />,
      )}
    </div>
  )
}
