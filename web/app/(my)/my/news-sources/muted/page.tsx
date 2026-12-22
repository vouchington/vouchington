import { getTranslations } from '@/lib/i18n/get-translations'
import { requireCurrentUser } from '@/lib/auth/require-current-user'
import { BookmarkPageHeader } from '@/components/my/bookmark-page-header'
import { bookmarkRouteConfigData } from '@/lib/bookmark-route-config-data'
import { translatedNoIndexMetadata } from '@/lib/seo/translated-metadata'
import { UserRssFeedRelationRoute } from '@/components/users/user-relation-route-pages'

export const dynamic = 'force-dynamic'
export const generateMetadata = translatedNoIndexMetadata(
  bookmarkRouteConfigData['news-sources/muted'].title,
)

export default async function MyNewsSourcesMutedPage() {
  const [t, currentUser] = await Promise.all([getTranslations(), requireCurrentUser()])

  return (
    <div
      className='space-y-6'
      data-pw='my-news-sources-muted-page'
    >
      <BookmarkPageHeader routeKey='news-sources/muted' />
      <UserRssFeedRelationRoute
        idOrUsername={currentUser.id}
        listType='muted'
        feedType='article'
        emptyTitle={t('shared.emptyList.mutedNewsSources')}
        emptyDescription={t('shared.emptyList.mutedNewsSourcesHint')}
      />
    </div>
  )
}
