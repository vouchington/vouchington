import type { Metadata } from 'next'
import { UserViewedRssFeedRoute } from '@/components/users/user-relation-route-pages'
import { generateUserSubpageMetadata } from '@/lib/users/user-subpage-metadata'

export const dynamic = 'force-dynamic'

interface PageProps {
  params: Promise<{ idOrUsername: string }>
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { idOrUsername } = await params
  return generateUserSubpageMetadata(idOrUsername, 'shared.user.pageTitle.viewedSources', {
    ownerOnly: true,
  })
}

export default async function UserViewedRssFeedsPage({ params }: PageProps) {
  const { idOrUsername } = await params
  return (
    <UserViewedRssFeedRoute
      idOrUsername={idOrUsername}
      emptyTitle='No recently viewed feeds'
      emptyDescription='There are no recently viewed feeds to show.'
    />
  )
}
