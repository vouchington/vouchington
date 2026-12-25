import type { Metadata } from 'next'
import Link from 'next/link'
import { MediaItemListingPage } from '@/components/feed/media-item-listing-page'
import { AddSourceButton } from '@/components/sources/add-source-button'
import { Button } from '@/components/ui/button'
import { getEffectiveServerFeatureFlag } from '@/lib/feature-flags/server'
import { createTranslatedPageMetadata } from '@/lib/seo/translated-page-metadata'

export const dynamic = 'force-dynamic'

export function generateMetadata(): Promise<Metadata> {
  return createTranslatedPageMetadata({
    titleKey: 'extracted.shared.browsePageHeader.videos_c9a96394',
    descriptionKey: 'extracted.shared.browsePageHeader.latestVideosFromTheChannelsYou_0b44ed38',
    path: '/videos',
  })
}

export default async function VideosPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  return MediaItemListingPage({
    searchParams,
    mediaType: 'video',
    path: '/videos',
    titleKey: 'extracted.shared.browsePageHeader.videos_c9a96394',
    descriptionKey: 'extracted.shared.browsePageHeader.latestVideosFromTheChannelsYou_0b44ed38',
    routeKey: 'videos',
    headerActions: async () => {
      const fediverseEnabled = await getEffectiveServerFeatureFlag('fediverse')
      return (
        <div className='flex flex-wrap gap-2'>
          {fediverseEnabled ? (
            <Button
              asChild
              variant='outline'
            >
              <Link
                data-pw='videos-search-peertube'
                href='/fediverse?provider=peertube'
              >
                Search PeerTube
              </Link>
            </Button>
          ) : null}
          <AddSourceButton kind='video' />
        </div>
      )
    },
  })
}
