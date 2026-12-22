import { getTranslations } from '@/lib/i18n/get-translations'
import { requireCurrentUser } from '@/lib/auth/require-current-user'
import { getUserTopicsCollection } from '@/lib/api/server'
import { bookmarkRouteConfigData } from '@/lib/bookmark-route-config-data'
import { translatedNoIndexMetadata } from '@/lib/seo/translated-metadata'
import { BookmarkPageHeader } from '@/components/my/bookmark-page-header'
import { PaginatedUserTopicList } from '@/components/users/paginated-user-topic-list'

export const dynamic = 'force-dynamic'
export const generateMetadata = translatedNoIndexMetadata(
  bookmarkRouteConfigData['topics/following'].title,
)

export default async function MyTopicsFollowingPage() {
  const [t, currentUser] = await Promise.all([getTranslations(), requireCurrentUser()])
  const topicsData = await getUserTopicsCollection(currentUser.id, 'following')
  return (
    <div
      className='space-y-6'
      data-pw='my-topics-following-page'
    >
      <BookmarkPageHeader routeKey='topics/following' />
      <PaginatedUserTopicList
        initialData={topicsData!}
        endpoint={`/api/v1/users/${encodeURIComponent(currentUser.id)}/topics/following`}
        emptyTitle={t('shared.emptyList.followedTopics')}
        emptyDescription={t('shared.emptyList.followedTopicsHint')}
      />
    </div>
  )
}
