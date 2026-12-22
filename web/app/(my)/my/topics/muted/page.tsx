import { getTranslations } from '@/lib/i18n/get-translations'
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
  const [t, currentUser] = await Promise.all([getTranslations(), requireCurrentUser()])
  return (
    <div
      className='space-y-6'
      data-pw='my-topics-muted-page'
    >
      <BookmarkPageHeader routeKey='topics/muted' />
      <UserTopicRelationRoute
        idOrUsername={currentUser.id}
        listType='muted'
        emptyTitle={t('shared.emptyList.mutedTopics')}
        emptyDescription={t('shared.emptyList.mutedTopicsHint')}
        relationAction={USER_RELATION_ACTIONS.topic.muted}
      />
    </div>
  )
}
