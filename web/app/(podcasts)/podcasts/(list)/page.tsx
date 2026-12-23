export const dynamic = 'force-dynamic'

import type { Metadata } from 'next'
import { getTranslations } from '@/lib/i18n/get-translations'
import { createPageMetadata } from '@/lib/seo/metadata'
import { BrowseFeedPage } from '@/components/sources/browse-feed-page'

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations()
  return createPageMetadata({
    title: 'Podcasts',
    description: t('shared.pages.descriptions.podcasts'),
    path: '/podcasts',
  })
}

export default async function PodcastsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const t = await getTranslations()
  return BrowseFeedPage({
    searchParams,
    feedType: 'podcast',
    path: '/podcasts',
    title: 'Podcasts',
    collectionDescription: t('shared.pages.descriptions.podcasts'),
    listName: 'Podcasts',
    routeKey: 'podcasts',
    sourceKind: 'podcast',
    listTestId: 'podcasts-list',
    breadcrumb: { kind: 'message', key: 'extracted.podcasts.page.podcasts_1a2b3c4e' },
    emptyTitleKey: 'extracted.podcasts.page.noPodcastsFound_db2eb9ae',
    emptySearchKey: 'extracted.podcasts.page.noPodcastsMatchYourSearchTryAdjusting_2b3c4d5f',
    emptyDefaultKey: 'extracted.podcasts.page.noPodcastFeedsHaveBeenAddedYet_3c4d5e60',
    showFooter: false,
    includeHostnameElections: false,
    itemTitle: 'title',
  })
}
