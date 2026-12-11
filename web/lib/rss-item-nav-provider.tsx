'use client'

import { useMemo } from 'react'
import { RssItemNavContext } from './rss-item-nav-context'

const noopLoadMore = () => {}

export function RssItemNavProvider({
  children,
  orderedItemIds,
  hasNextPage = false,
  endCursor = null,
  resetKey,
  loadingMore = false,
  onLoadMore = noopLoadMore,
}: {
  children: React.ReactNode
  orderedItemIds: string[]
  hasNextPage?: boolean
  endCursor?: string | null
  resetKey?: symbol
  loadingMore?: boolean
  onLoadMore?: () => void | Promise<void | boolean>
}) {
  const value = useMemo(
    () => ({ orderedItemIds, hasNextPage, endCursor, resetKey, loadingMore, loadMore: onLoadMore }),
    [orderedItemIds, hasNextPage, endCursor, resetKey, loadingMore, onLoadMore],
  )
  return <RssItemNavContext.Provider value={value}>{children}</RssItemNavContext.Provider>
}
