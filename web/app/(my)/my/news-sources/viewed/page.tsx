import { getTranslations } from '@/lib/i18n/get-translations'
import { requireCurrentUser } from '@/lib/auth/require-current-user'
import { BookmarkPageHeader } from '@/components/my/bookmark-page-header'
import { bookmarkRouteConfigData } from '@/lib/bookmark-route-config-data'
import { translatedNoIndexMetadata } from '@/lib/seo/translated-metadata'
import { UserViewedRssFeedRoute } from '@/components/users/user-relation-route-pages'

export const dynamic = 'force-dynamic'
export const generateMetadata = translatedNoIndexMetadata(
  bookmarkRouteConfigData['news-sources/viewed'].title,
)

export default async function MyNewsSourcesViewedPage() {
  const [t, currentUser] = await Promise.all([getTranslations(), requireCurrentUser()])

  return (
    <div
      className='space-y-6'
      data-pw='my-news-sources-viewed-page'
    >
      <BookmarkPageHeader routeKey='news-sources/viewed' />
      <UserViewedRssFeedRoute
        idOrUsername={currentUser.id}
        feedType='article'
        emptyTitle={t('shared.emptyList.viewedNewsSources')}
        emptyDescription={t('shared.emptyList.viewedNewsSourcesHint')}
      />
    </div>
  )
}
