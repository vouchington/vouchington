import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { getUserCommunitiesCollection } from '@/lib/api/server'
import { PaginatedUserCommunityList } from '@/components/users/paginated-user-community-list'
import { getTranslations } from '@/lib/i18n/get-translations'
import { generateUserSubpageMetadata } from '@/lib/users/user-subpage-metadata'

export const dynamic = 'force-dynamic'

interface PageProps {
  params: Promise<{ idOrUsername: string }>
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { idOrUsername } = await params
  return generateUserSubpageMetadata(idOrUsername, 'shared.user.pageTitle.communities')
}

export default async function UserMemberCommunitiesRoute({ params }: PageProps) {
  const { idOrUsername } = await params
  const [t, communitiesData] = await Promise.all([
    getTranslations(),
    getUserCommunitiesCollection(idOrUsername, 'member'),
  ])
  if (!communitiesData) notFound()

  return (
    <PaginatedUserCommunityList
      initialData={communitiesData}
      endpoint={`/api/v1/users/${encodeURIComponent(idOrUsername)}/communities/member`}
      emptyTitle={t('extracted.member.page.noMemberCommunities_90533240')}
      emptyDescription={t('extracted.member.page.thisUserIsNotAMember_1f8c3a56')}
    />
  )
}
