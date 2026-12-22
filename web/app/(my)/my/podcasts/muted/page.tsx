import { getTranslations } from '@/lib/i18n/get-translations'
import { requireCurrentUser } from '@/lib/auth/require-current-user'
import { BookmarkPageHeader } from '@/components/my/bookmark-page-header'
import { bookmarkRouteConfigData } from '@/lib/bookmark-route-config-data'
import { translatedNoIndexMetadata } from '@/lib/seo/translated-metadata'
import { UserRssFeedRelationRoute } from '@/components/users/user-relation-route-pages'

export const dynamic = 'force-dynamic'
export const generateMetadata = translatedNoIndexMetadata(
  bookmarkRouteConfigData['podcasts/muted'].title,
)

export default async function MyPodcastsMutedPage() {
  const [t, currentUser] = await Promise.all([getTranslations(), requireCurrentUser()])

  return (
    <div
      className='space-y-6'
      data-pw='my-podcasts-muted-page'
    >
      <BookmarkPageHeader routeKey='podcasts/muted' />
      <UserRssFeedRelationRoute
        idOrUsername={currentUser.id}
        listType='muted'
        feedType='podcast'
        emptyTitle={t('shared.emptyList.mutedPodcasts')}
        emptyDescription={t('shared.emptyList.mutedPodcastsHint')}
      />
    </div>
  )
}
