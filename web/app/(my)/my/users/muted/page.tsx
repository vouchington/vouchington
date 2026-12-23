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
  bookmarkRouteConfigData['users/muted'].title,
)

export default async function MyUsersMutedPage() {
  const [t, currentUser] = await Promise.all([getTranslations(), requireCurrentUser()])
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
          emptyTitle={t('shared.emptyList.mutedUsers')}
          emptyDescription={t('shared.emptyList.mutedUsersHint')}
          relationAction={USER_RELATION_ACTIONS.user.muted}
        />,
      )}
    </div>
  )
}
