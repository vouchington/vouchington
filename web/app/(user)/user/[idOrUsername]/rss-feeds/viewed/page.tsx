import type { Metadata } from 'next'
import { getTranslations } from '@/lib/i18n/get-translations'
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
  const [t, { idOrUsername }] = await Promise.all([getTranslations(), params])
  return (
    <UserViewedRssFeedRoute
      idOrUsername={idOrUsername}
      emptyTitle={t('extracted.users.userRssFeedRoute.noRecentlyViewedFeeds_a76ac15f')}
      emptyDescription={t(
        'extracted.users.userRssFeedRoute.thereAreNoRecentlyViewedFeeds_722a13c8',
      )}
    />
  )
}
