import { streamRelationList } from '@/components/users/relation-first-page'
import { getSeriesRelationships } from '@/lib/api/server/experience-series'
import { SeriesRelationships } from './series-relationships'
import { requireCurrentUser } from '@/lib/auth/require-current-user'
import { bookmarkRouteConfigData } from '@/lib/bookmark-route-config-data'
import { translatedNoIndexMetadata } from '@/lib/seo/translated-metadata'
import { BookmarkPageHeader } from '@/components/my/bookmark-page-header'
import { UserPostRelationRoute } from '@/components/users/user-post-relation-route'

export const dynamic = 'force-dynamic'
export const generateMetadata = translatedNoIndexMetadata(
  bookmarkRouteConfigData['posts/following'].title,
)

export default async function MyPostsFollowingPage() {
  const currentUser = await requireCurrentUser()
  return (
    <div
      className='space-y-6'
      data-pw='my-posts-following-page'
    >
      <BookmarkPageHeader routeKey='posts/following' />
      {streamRelationList(
        getSeriesRelationships().then(data => <SeriesRelationships initialData={data} />),
      )}
      {streamRelationList(
        <UserPostRelationRoute
          idOrUsername={currentUser.id}
          listType='following'
        />,
      )}
    </div>
  )
}
