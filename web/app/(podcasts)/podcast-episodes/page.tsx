import type { Metadata } from 'next'
import { MediaItemListingPage } from '@/components/feed/media-item-listing-page'
import { AddSourceButton } from '@/components/sources/add-source-button'
import { createTranslatedPageMetadata } from '@/lib/seo/translated-page-metadata'

export const dynamic = 'force-dynamic'

export function generateMetadata(): Promise<Metadata> {
  return createTranslatedPageMetadata({
    titleKey: 'extracted.shared.browsePageHeader.podcastEpisodes_093bc80f',
    descriptionKey:
      'extracted.shared.browsePageHeader.latestPodcastEpisodesFromTheSources_c768349d',
    path: '/podcast-episodes',
  })
}

export default async function PodcastEpisodesPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  return MediaItemListingPage({
    searchParams,
    mediaType: 'audio',
    path: '/podcast-episodes',
    titleKey: 'extracted.shared.browsePageHeader.podcastEpisodes_093bc80f',
    descriptionKey:
      'extracted.shared.browsePageHeader.latestPodcastEpisodesFromTheSources_c768349d',
    routeKey: 'podcast-episodes',
    headerActions: () => <AddSourceButton kind='podcast' />,
  })
}
