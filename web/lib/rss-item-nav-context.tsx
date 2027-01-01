'use client'

import { createContext, use } from 'react'
import type { RssFeedItemResponseBody } from '@/types/api-responses'

export interface RssItemNavContextValue {
  orderedItemIds: string[]
  hasNextPage: boolean
  endCursor?: string | null
  resetKey?: symbol
  loadingMore: boolean
  loadMore: () => void | Promise<void | boolean>
  /** The article from the loaded list. Lists that do not carry full articles leave it out. */
  getArticle?: (id: string) => RssFeedItemResponseBody | undefined
}

export const RssItemNavContext = createContext<RssItemNavContextValue | null>(null)

/**
 * Returns the nav context if provided by a parent list component, or null for
 * direct URL access (no list context). Use orderedItemIds to build prev/next.
 */
export function useRssItemNav(): RssItemNavContextValue | null {
  return use(RssItemNavContext)
}
