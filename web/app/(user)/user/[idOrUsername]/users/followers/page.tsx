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
  return generateUserSubpageMetadata(idOrUsername, 'shared.user.pageTitle.followers')
}

export default async function UserFollowersRoute({ params }: PageProps) {
  const { idOrUsername } = await params
  const [t, list] = await Promise.all([
    getTranslations(),
    renderProfileUserList({
      idOrUsername,
      listType: 'followers',
      emptyTitle: 'No followers',
      emptyDescription: 'This user does not have any followers yet.',
    }),
  ])
  return (
    <>
      <h1 className='sr-only'>{t('extracted.followers.page.followers_a145ab34')}</h1>
      {list}
    </>
  )
}
