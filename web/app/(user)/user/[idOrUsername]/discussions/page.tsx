import type { Metadata } from 'next'
import { UserPostsPage } from '@/components/users/user-posts-page'
import { generateUserSubpageMetadata } from '@/lib/users/user-subpage-metadata'

export const dynamic = 'force-dynamic'

export async function generateMetadata({
  params,
}: {
  params: Promise<{ idOrUsername: string }>
}): Promise<Metadata> {
  const { idOrUsername } = await params
  return generateUserSubpageMetadata(idOrUsername, 'shared.user.pageTitle.discussions')
}

interface PageProps {
  params: Promise<{ idOrUsername: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

export default async function UserDiscussionsPageRoute({ params, searchParams }: PageProps) {
  const { idOrUsername } = await params
  const { time_range } = await searchParams

  return (
    <UserPostsPage
      idOrUsername={idOrUsername}
      timeRange={time_range}
      postTypes='discussion'
    />
  )
}
