import type { Metadata } from 'next'
import { getTranslations } from '@/lib/i18n/get-translations'
import { notFound } from 'next/navigation'
import { PaginatedUserTopicList } from '@/components/users/paginated-user-topic-list'
import { getUserTopicsCollection } from '@/lib/api/server'
import { generateUserSubpageMetadata } from '@/lib/users/user-subpage-metadata'

export const dynamic = 'force-dynamic'

interface PageProps {
  params: Promise<{ idOrUsername: string }>
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { idOrUsername } = await params
  return generateUserSubpageMetadata(idOrUsername, 'shared.user.pageTitle.followedTopics')
}

export default async function UserFollowingTopicsRoute({ params }: PageProps) {
  const { idOrUsername } = await params
  const [t, topicsData] = await Promise.all([
    getTranslations(),
    getUserTopicsCollection(idOrUsername, 'following'),
  ])
  if (!topicsData) notFound()

  return (
    <PaginatedUserTopicList
      initialData={topicsData}
      endpoint={`/api/v1/users/${encodeURIComponent(idOrUsername)}/topics/following`}
      emptyTitle={t('shared.emptyList.followedTopics')}
      emptyDescription={t('shared.emptyList.userFollowedTopicsHint')}
    />
  )
}
