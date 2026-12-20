import type { Metadata } from 'next'
import { renderProfileUserList } from '@/components/users/render-profile-user-list'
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
  const { idOrUsername } = await params
  const [t, list] = await Promise.all([
    getTranslations(),
    renderProfileUserList({
      idOrUsername,
      listType: 'following',
      emptyTitle: 'No followed users',
      emptyDescription: 'This user is not following anyone.',
    }),
  ])
  return (
    <>
      <h1 className='sr-only'>{t('extracted.following.page.followingUsers_5f804115')}</h1>
      {list}
    </>
  )
}
