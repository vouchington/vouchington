import { streamRelationList } from '@/components/users/relation-first-page'
import type { Metadata } from 'next'
import { requireCurrentUser } from '@/lib/auth/require-current-user'
import { createNoIndexMetadata } from '@/lib/seo/metadata'
import { BookmarkPageHeader } from '@/components/my/bookmark-page-header'
import { UserUserRelationRoute } from '@/components/users/user-relation-route-pages'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = createNoIndexMetadata('My Followed Users')

export default async function MyUsersFollowingPage() {
  const currentUser = await requireCurrentUser()
  return (
    <div
      className='space-y-6'
      data-pw='my-users-following-page'
    >
      <BookmarkPageHeader routeKey='users/following' />
      {streamRelationList(
        <UserUserRelationRoute
          idOrUsername={currentUser.id}
          listType='following'
          emptyTitle='No followed users'
          emptyDescription='You are not following anyone yet.'
        />,
      )}
    </div>
  )
}
