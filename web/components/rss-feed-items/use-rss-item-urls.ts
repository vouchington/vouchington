import { usePathname, useSearchParams } from 'next/navigation'
import { useState } from 'react'
import { useRssItemNav } from '@/lib/rss-item-nav-context'
import { RSS_ITEM_PARAM } from '@/lib/rss-item-modal'

export function useRssItemUrls(
  currentItemId: string,
  previousUrl?: string | null,
  nextUrl?: string | null,
) {
  const pathname = usePathname()
  const currentSearchParams = useSearchParams()
  const navContext = useRssItemNav()
  const ids = navContext?.orderedItemIds
  const index = ids?.indexOf(currentItemId) ?? -1
  // The shown article can be outside the list: it was just hidden and its replacement is loading
  // or failed, or the replacement left the list with it (the rest of a hidden story). The last
  // listed position keeps both neighbors reachable.
  const [seenIndex, setSeenIndex] = useState<number>()
  if (index !== -1 && seenIndex !== index) setSeenIndex(index)
  function buildNavUrl(itemId: string): string {
    const params = new URLSearchParams(currentSearchParams?.toString() ?? '')
    params.delete('rss_item_nav')
    params.set(RSS_ITEM_PARAM, itemId)
    return `${pathname}?${params.toString()}`
  }
  let effectivePreviousUrl: string | null | undefined = previousUrl
  let effectiveNextUrl: string | null | undefined = nextUrl
  let atEnd = false
  if (ids) {
    // A removed article's successor has moved into its position.
    const previousIndex = (index === -1 ? (seenIndex ?? 0) : index) - 1
    const nextIndex = index === -1 ? seenIndex : index + 1
    atEnd = nextIndex === ids.length
    const previousId = ids[previousIndex]
    const nextId = nextIndex === undefined ? undefined : ids[nextIndex]
    effectivePreviousUrl = previousId ? buildNavUrl(previousId) : null
    effectiveNextUrl = nextId ? buildNavUrl(nextId) : null
  }
  return { effectivePreviousUrl, effectiveNextUrl, atEnd }
}
