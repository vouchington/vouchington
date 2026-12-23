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
  bookmarkRouteConfigData['users/subscribed-posts'].title,
)

export default async function MyUsersSubscribedPostsPage() {
  const [t, currentUser] = await Promise.all([getTranslations(), requireCurrentUser()])
  return (
    <div
      className='space-y-6'
      data-pw='my-users-subscribed-posts-page'
    >
      <BookmarkPageHeader routeKey='users/subscribed-posts' />
      {streamRelationList(
        <UserUserRelationRoute
          idOrUsername={currentUser.id}
          listType='subscribed-posts'
          emptyTitle={t('shared.emptyList.subscribedUsers')}
          emptyDescription={t('shared.emptyList.subscribedUsersHint')}
          relationAction={USER_RELATION_ACTIONS.user.subscribedPosts}
        />,
      )}
    </div>
  )
}
