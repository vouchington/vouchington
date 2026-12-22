import { streamRelationList } from '@/components/users/relation-first-page'
import { requireCurrentUser } from '@/lib/auth/require-current-user'
import { bookmarkRouteConfigData } from '@/lib/bookmark-route-config-data'
import { translatedNoIndexMetadata } from '@/lib/seo/translated-metadata'
import { BookmarkPageHeader } from '@/components/my/bookmark-page-header'
import { UserPostRelationRoute } from '@/components/users/user-post-relation-route'

export const dynamic = 'force-dynamic'
export const generateMetadata = translatedNoIndexMetadata(
  bookmarkRouteConfigData['posts/subscribed'].title,
)

export default async function MyPostsSubscribedPage() {
  const currentUser = await requireCurrentUser()
  return (
    <div
      className='space-y-6'
      data-pw='my-posts-subscribed-page'
    >
      <BookmarkPageHeader routeKey='posts/subscribed' />
      {streamRelationList(
        <UserPostRelationRoute
          idOrUsername={currentUser.id}
          listType='subscribed'
        />,
      )}
    </div>
  )
}
