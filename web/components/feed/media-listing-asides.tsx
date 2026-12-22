import { Suspense } from 'react'
import { DiscoveryAsides } from '@/components/asides/discovery-asides'
import { RecentlyViewedAside } from '@/components/news/recently-viewed-aside'
import { NewsHistorySlot } from '@/components/news/news-history-slot'
export function MediaItemListingAside() {
  return (
    <Suspense fallback={null}>
      <DiscoveryAsides />
    </Suspense>
  )
}

export function NewsListingAside() {
  return (
    <>
      <RecentlyViewedAside inline />
      <MediaItemListingAside />
    </>
  )
}

export function SessionListingAside() {
  return (
    <>
      <NewsHistorySlot />
      <MediaItemListingAside />
    </>
  )
}
