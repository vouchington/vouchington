export const dynamic = 'force-dynamic'

import type { Metadata } from 'next'
import { getTranslations } from '@/lib/i18n/get-translations'
import { createTranslatedPageMetadata } from '@/lib/seo/translated-page-metadata'
import { BrowseFeedPage } from '@/components/sources/browse-feed-page'

export function generateMetadata(): Promise<Metadata> {
  return createTranslatedPageMetadata({
    titleKey: 'extracted.podcasts.page.podcasts_1a2b3c4e',
    descriptionKey: 'shared.pages.descriptions.podcasts',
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
    titleKey: 'extracted.podcasts.page.podcasts_1a2b3c4e',
    collectionDescription: t('shared.pages.descriptions.podcasts'),
    routeKey: 'podcasts',
    sourceKind: 'podcast',
    listTestId: 'podcasts-list',
    breadcrumbKey: 'extracted.podcasts.page.podcasts_1a2b3c4e',
    emptyTitleKey: 'extracted.podcasts.page.noPodcastsFound_db2eb9ae',
    emptySearchKey: 'extracted.podcasts.page.noPodcastsMatchYourSearchTryAdjusting_2b3c4d5f',
    emptyDefaultKey: 'extracted.podcasts.page.noPodcastFeedsHaveBeenAddedYet_3c4d5e60',
    showFooter: false,
    includeHostnameElections: false,
    itemTitle: 'title',
  })
}
