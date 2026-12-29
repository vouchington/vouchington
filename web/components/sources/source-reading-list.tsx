'use client'

import type { ReactNode } from 'react'
import { useReaderImpressions } from '@/lib/api/client/reader-impression'

export function SourceReadingList({
  ids,
  queryKey,
  dataPw = 'channels-list',
  children,
}: {
  ids: string[]
  queryKey: string
  dataPw?: 'channels-list' | 'news-sources-list' | 'podcasts-list' | 'podcasts-category-list'
  children: ReactNode
}) {
  const { id: impressionList, ref: observeList } = useReaderImpressions(
    { list_kind: 'sources' },
    'rss_feed',
    queryKey,
    ids,
  )
  return (
    <div
      ref={observeList}
      data-impression-list={impressionList}
      className='space-y-4'
      data-pw={dataPw}
    >
      {children}
    </div>
  )
}
