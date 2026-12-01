import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { PaginatedUserList } from '@/components/users/paginated-user-list'
import { getUserUsersCollection } from '@/lib/api/server'
import { getCurrentUser } from '@/lib/auth/get-current-user'
import { getTranslations } from '@/lib/i18n/get-translations'
import { generateUserSubpageMetadata } from '@/lib/users/user-subpage-metadata'

export const dynamic = 'force-dynamic'

interface PageProps {
  params: Promise<{ idOrUsername: string }>
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { idOrUsername } = await params
  return generateUserSubpageMetadata(idOrUsername, 'shared.user.pageTitle.following')
}

export default async function UserFollowingUsersRoute({ params }: PageProps) {
  const t = await getTranslations()
  const { idOrUsername } = await params
  const [usersData, currentUser] = await Promise.all([
    getUserUsersCollection(idOrUsername, 'following'),
    getCurrentUser(),
  ])
  if (!usersData) notFound()

  return (
    <>
      <h1 className='sr-only'>{t('extracted.following.page.followingUsers_5f804115')}</h1>
      <PaginatedUserList
        initialData={usersData}
        endpoint={`/api/v1/users/${encodeURIComponent(idOrUsername)}/users/following`}
        emptyTitle='No followed users'
        emptyDescription='This user is not following anyone.'
        currentUserId={currentUser?.id}
      />
    </>
  )
}
