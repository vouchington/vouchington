'use client'

import { useMemo, type ReactNode } from 'react'
import { InlineReadingContext } from './inline-reading-context'
import { useInlineReadBatches } from './use-inline-read-batches'
import { useInlineReadTracking } from './use-inline-read-tracking'

export function InlineReadingProvider({
  viewerId,
  batchLimit,
  contentHtml,
  children,
}: {
  viewerId?: string
  batchLimit?: number
  contentHtml: Record<string, string>
  children: ReactNode
}) {
  const { marked, enqueue } = useInlineReadBatches(viewerId, batchLimit)
  const observeEnd = useInlineReadTracking(!!viewerId, enqueue)
  const value = useMemo(
    () => ({ marked, observeEnd, contentHtml }),
    [marked, observeEnd, contentHtml],
  )
  return <InlineReadingContext.Provider value={value}>{children}</InlineReadingContext.Provider>
}
