export const dynamic = 'force-dynamic'

import type { Metadata } from 'next'
import { getTranslations } from '@/lib/i18n/get-translations'
import { createTranslatedPageMetadata } from '@/lib/seo/translated-page-metadata'
import { BrowseFeedPage } from '@/components/sources/browse-feed-page'

export function generateMetadata(): Promise<Metadata> {
  return createTranslatedPageMetadata({
    titleKey: 'extracted.shared.browsePageHeader.newsSources_238ad263',
    descriptionKey: 'shared.pages.descriptions.newsSources',
    path: '/news-sources',
  })
}

export default async function NewsSourcesPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const t = await getTranslations()
  return BrowseFeedPage({
    searchParams,
    feedType: 'article',
    path: '/news-sources',
    titleKey: 'extracted.shared.browsePageHeader.newsSources_238ad263',
    collectionDescription: t('shared.pages.descriptions.newsSources'),
    routeKey: 'news-sources',
    sourceKind: 'news',
    listTestId: 'news-sources-list',
    breadcrumbKey: 'extracted.shared.browsePageHeader.newsSources_238ad263',
    emptyTitleKey: 'extracted.newsSources.page.noNewsSourcesFound_21938829',
    emptySearchKey: 'extracted.newsSources.page.noNewsSourcesMatchYourSearch_d354bc36',
    emptyDefaultKey: 'extracted.newsSources.page.noNewsSourcesHaveBeenAdded_f3ce03b4',
    showFooter: true,
    includeHostnameElections: true,
    itemTitle: 'title-or-topic',
  })
}
