import type { Metadata } from 'next'
import { MediaItemListingPage } from '@/components/feed/media-item-listing-page'
import { AddSourceButton } from '@/components/sources/add-source-button'
import { createTranslatedPageMetadata } from '@/lib/seo/translated-page-metadata'

export const dynamic = 'force-dynamic'

export function generateMetadata(): Promise<Metadata> {
  return createTranslatedPageMetadata({
    titleKey: 'extracted.shared.browsePageHeader.news_69752f23',
    descriptionKey: 'extracted.shared.browsePageHeader.latestNewsFromAcrossTheWeb_64c5c26e',
    path: '/news',
  })
}

export default async function NewsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  return MediaItemListingPage({
    searchParams,
    mediaType: 'article',
    path: '/news',
    titleKey: 'extracted.shared.browsePageHeader.news_69752f23',
    descriptionKey: 'extracted.shared.browsePageHeader.latestNewsFromAcrossTheWeb_64c5c26e',
    routeKey: 'news',
    includeTopics: true,
    dataPw: 'localization-smoke-news-page',
    headerActions: () => <AddSourceButton kind='news' />,
  })
}
