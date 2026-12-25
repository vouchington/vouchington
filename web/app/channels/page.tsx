export const dynamic = 'force-dynamic'

import type { Metadata } from 'next'
import { getTranslations } from '@/lib/i18n/get-translations'
import { createTranslatedPageMetadata } from '@/lib/seo/translated-page-metadata'
import { BrowseFeedPage } from '@/components/sources/browse-feed-page'

export function generateMetadata(): Promise<Metadata> {
  return createTranslatedPageMetadata({
    titleKey: 'extracted.lib.bookmarkRouteConfigDataMedia.channels_4c8906cf',
    descriptionKey: 'shared.pages.descriptions.channels',
    path: '/channels',
  })
}

export default async function ChannelsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const t = await getTranslations()
  return BrowseFeedPage({
    searchParams,
    feedType: 'video',
    path: '/channels',
    titleKey: 'extracted.lib.bookmarkRouteConfigDataMedia.channels_4c8906cf',
    collectionDescription: t('shared.pages.descriptions.channels'),
    routeKey: 'channels',
    sourceKind: 'video',
    listTestId: 'channels-list',
    breadcrumbKey: 'extracted.lib.bookmarkRouteConfigDataMedia.channels_4c8906cf',
    emptyTitleKey: 'extracted.channels.page.noChannelsFound_86350898',
    emptySearchKey: 'extracted.channels.page.noChannelsMatchYourSearchTry_c640eb88',
    emptyDefaultKey: 'extracted.channels.page.noVideoChannelsHaveBeenAdded_19eb06b1',
    showFooter: true,
    includeHostnameElections: true,
    itemTitle: 'title-or-topic',
  })
}
