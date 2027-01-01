'use client'

import { useMemo, type ReactNode } from 'react'
import { InlineReadingContext } from './inline-reading-context'
import type { NewsItemClusterData } from './use-news-item-clusters'
import { useInlineReadBatches } from './use-inline-read-batches'
import { useInlineReadTracking } from './use-inline-read-tracking'
import { useInlineStoryBodies } from './use-inline-story-bodies'

export function InlineReadingProvider({
  viewerId,
  batchLimit,
  batchDelayMs,
  clusters,
  expandedStoryIds,
  contentHtml,
  children,
}: {
  viewerId?: string
  batchLimit?: number
  batchDelayMs?: number
  clusters: NewsItemClusterData[]
  expandedStoryIds: ReadonlySet<string>
  contentHtml: Record<string, string>
  children: ReactNode
}) {
  const { marked, enqueue } = useInlineReadBatches(viewerId, batchLimit, batchDelayMs)
  const observeEnd = useInlineReadTracking(!!viewerId, enqueue)
  const bodies = useInlineStoryBodies(clusters, expandedStoryIds, contentHtml)
  const { contentHtml: allContentHtml, pendingIds } = bodies
  const value = useMemo(
    () => ({ marked, observeEnd, contentHtml: allContentHtml, pendingIds }),
    [marked, observeEnd, allContentHtml, pendingIds],
  )
  return <InlineReadingContext.Provider value={value}>{children}</InlineReadingContext.Provider>
}
