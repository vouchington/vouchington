import { getTranslations } from '@/lib/i18n/get-translations'
import { requireCurrentUser } from '@/lib/auth/require-current-user'
import { BookmarkPageHeader } from '@/components/my/bookmark-page-header'
import { bookmarkRouteConfigData } from '@/lib/bookmark-route-config-data'
import { translatedNoIndexMetadata } from '@/lib/seo/translated-metadata'
import { UserViewedRssFeedRoute } from '@/components/users/user-relation-route-pages'

export const dynamic = 'force-dynamic'
export const generateMetadata = translatedNoIndexMetadata(
  bookmarkRouteConfigData['podcasts/viewed'].title,
)

export default async function MyPodcastsViewedPage() {
  const [t, currentUser] = await Promise.all([getTranslations(), requireCurrentUser()])

  return (
    <div
      className='space-y-6'
      data-pw='my-podcasts-viewed-page'
    >
      <BookmarkPageHeader routeKey='podcasts/viewed' />
      <UserViewedRssFeedRoute
        idOrUsername={currentUser.id}
        feedType='podcast'
        emptyTitle={t('shared.emptyList.viewedPodcasts')}
        emptyDescription={t('shared.emptyList.viewedPodcastsHint')}
      />
    </div>
  )
}
