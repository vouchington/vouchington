'use client'

import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { subscribeReadBookmarks } from '@/components/shared/read-bookmark-updates'
import { InlineReadingContext } from './inline-reading-context'
import type { NewsItemClusterData } from './use-news-item-clusters'
import { useInlineReadBatches } from './use-inline-read-batches'
import { useInlineReadTracking } from './use-inline-read-tracking'
import { useInlineStoryBodies } from './use-inline-story-bodies'

export function InlineReadingProvider({
  viewerId,
  batchLimit,
  clusters,
  expandedStoryIds,
  contentHtml,
  children,
}: {
  viewerId?: string
  batchLimit?: number
  clusters: NewsItemClusterData[]
  expandedStoryIds: ReadonlySet<string>
  contentHtml: Record<string, string>
  children: ReactNode
}) {
  const { marked, enqueue } = useInlineReadBatches(viewerId, batchLimit)
  const observeEnd = useInlineReadTracking(!!viewerId, enqueue)
  const [readChanges, setReadChanges] = useState<ReadonlyMap<string, boolean>>(new Map())
  useEffect(
    () =>
      subscribeReadBookmarks(change => {
        if (change.viewerId !== viewerId || change.type !== 'rss_feed_item') return
        setReadChanges(previous => new Map(previous).set(change.id, change.read))
      }),
    [viewerId],
  )
  const bodies = useInlineStoryBodies(clusters, expandedStoryIds, contentHtml)
  const { contentHtml: allContentHtml, pendingIds } = bodies
  const value = useMemo(
    () => ({ marked, readChanges, observeEnd, contentHtml: allContentHtml, pendingIds }),
    [marked, readChanges, observeEnd, allContentHtml, pendingIds],
  )
  return <InlineReadingContext.Provider value={value}>{children}</InlineReadingContext.Provider>
}
