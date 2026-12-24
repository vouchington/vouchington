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
  // Hiding the shown article removes it from the list before its replacement loads, and that
  // load can fail. Its last position keeps both neighbors reachable.
  const [seen, setSeen] = useState<{ itemId: string; index: number }>()
  if (index !== -1 && (seen?.itemId !== currentItemId || seen.index !== index)) {
    setSeen({ itemId: currentItemId, index })
  }
  function buildNavUrl(itemId: string): string {
    const params = new URLSearchParams(currentSearchParams?.toString() ?? '')
    params.delete('rss_item_nav')
    params.set(RSS_ITEM_PARAM, itemId)
    return `${pathname}?${params.toString()}`
  }
  let effectivePreviousUrl: string | null | undefined = previousUrl
  let effectiveNextUrl: string | null | undefined = nextUrl
  if (ids) {
    const removedFrom = seen?.itemId === currentItemId ? seen.index : undefined
    // A removed article's successor has moved into its position.
    const previousIndex = (index === -1 ? (removedFrom ?? 0) : index) - 1
    const nextIndex = index === -1 ? removedFrom : index + 1
    const previousId = ids[previousIndex]
    const nextId = nextIndex === undefined ? undefined : ids[nextIndex]
    effectivePreviousUrl = previousId ? buildNavUrl(previousId) : null
    effectiveNextUrl = nextId ? buildNavUrl(nextId) : null
  }
  return { effectivePreviousUrl, effectiveNextUrl }
}
