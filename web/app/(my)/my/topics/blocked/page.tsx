import { getTranslations } from '@/lib/i18n/get-translations'
import { requireCurrentUser } from '@/lib/auth/require-current-user'
import { bookmarkRouteConfigData } from '@/lib/bookmark-route-config-data'
import { translatedNoIndexMetadata } from '@/lib/seo/translated-metadata'
import { BookmarkPageHeader } from '@/components/my/bookmark-page-header'
import { UserTopicRelationRoute } from '@/components/users/user-relation-route-pages'
import { USER_RELATION_ACTIONS } from '@/components/users/user-relation-actions'

export const dynamic = 'force-dynamic'
export const generateMetadata = translatedNoIndexMetadata(
  bookmarkRouteConfigData['topics/blocked'].title,
)

export default async function MyTopicsBlockedPage() {
  const [t, currentUser] = await Promise.all([getTranslations(), requireCurrentUser()])
  return (
    <div
      className='space-y-6'
      data-pw='my-topics-blocked-page'
    >
      <BookmarkPageHeader routeKey='topics/blocked' />
      <UserTopicRelationRoute
        idOrUsername={currentUser.id}
        listType='blocked'
        emptyTitle={t('shared.emptyList.blockedTopics')}
        emptyDescription={t('shared.emptyList.blockedTopicsHint')}
        relationAction={USER_RELATION_ACTIONS.topic.blocked}
      />
    </div>
  )
}
