import { usePathname, useSearchParams } from 'next/navigation'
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
  function buildNavUrl(itemId: string): string {
    const params = new URLSearchParams(currentSearchParams?.toString() ?? '')
    params.delete('rss_item_nav')
    params.set(RSS_ITEM_PARAM, itemId)
    return `${pathname}?${params.toString()}`
  }
  let effectivePreviousUrl: string | null | undefined = previousUrl
  let effectiveNextUrl: string | null | undefined = nextUrl
  if (navContext) {
    const ids = navContext.orderedItemIds
    const idx = ids.indexOf(currentItemId)
    if (idx !== -1) {
      effectivePreviousUrl = idx > 0 ? buildNavUrl(ids[idx - 1]!) : null
      effectiveNextUrl = idx < ids.length - 1 ? buildNavUrl(ids[idx + 1]!) : null
    } else {
      effectivePreviousUrl = null
      effectiveNextUrl = null
    }
  }
  return { effectivePreviousUrl, effectiveNextUrl }
}
