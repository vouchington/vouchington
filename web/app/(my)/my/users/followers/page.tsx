import { streamRelationList } from '@/components/users/relation-first-page'
import type { Metadata } from 'next'
import { requireCurrentUser } from '@/lib/auth/require-current-user'
import { createNoIndexMetadata } from '@/lib/seo/metadata'
import { BookmarkPageHeader } from '@/components/my/bookmark-page-header'
import { UserUserRelationRoute } from '@/components/users/user-relation-route-pages'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = createNoIndexMetadata('My Followers')

export default async function MyUsersFollowersPage() {
  const currentUser = await requireCurrentUser()
  return (
    <div
      className='space-y-6'
      data-pw='my-users-followers-page'
    >
      <BookmarkPageHeader routeKey='users/followers' />
      {streamRelationList(
        <UserUserRelationRoute
          idOrUsername={currentUser.id}
          listType='followers'
          emptyTitle='No followers'
          emptyDescription='You do not have any followers yet.'
        />,
      )}
    </div>
  )
}
