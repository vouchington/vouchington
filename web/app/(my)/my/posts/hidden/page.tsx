import { streamRelationList } from '@/components/users/relation-first-page'
import type { Metadata } from 'next'
import { requireCurrentUser } from '@/lib/auth/require-current-user'
import { createNoIndexMetadata } from '@/lib/seo/metadata'
import { BookmarkPageHeader } from '@/components/my/bookmark-page-header'
import { UserPostRelationRoute } from '@/components/users/user-relation-route-pages'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = createNoIndexMetadata('My Hidden Posts')

export default async function MyPostsHiddenPage() {
  const currentUser = await requireCurrentUser()
  return (
    <div
      className='space-y-6'
      data-pw='my-posts-hidden-page'
    >
      <BookmarkPageHeader routeKey='posts/hidden' />
      {streamRelationList(
        <UserPostRelationRoute
          idOrUsername={currentUser.id}
          listType='hidden'
        />,
      )}
    </div>
  )
}
