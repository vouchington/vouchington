'use client'

import { useState } from 'react'
import { usePaginatedList } from '@/hooks/use-paginated-list'
import { fetchCommunityBans } from '@/lib/api/client'
import type { CommunityBansResponseBody } from '@/types/api-responses'

export function useBanHistory(slug: string, initialData: CommunityBansResponseBody) {
  const history = usePaginatedList(
    initialData,
    `/api/v1/communities/${slug}/bans`,
    {},
    {
      loadPage: cursor => fetchCommunityBans(slug, cursor),
    },
  )
  const [request, setRequest] = useState<'more' | 'refreshing' | 'refresh'>('more')

  async function refreshHistory() {
    setRequest('refreshing')
    try {
      await history.refreshLoadedPages(() => fetchCommunityBans(slug))
    } finally {
      setRequest('refresh')
    }
  }

  async function loadMore() {
    if (history.fetchError && request === 'refresh') {
      await refreshHistory()
      // The retry did not consume the continuation cursor.
      return false
    }
    setRequest('more')
    return history.loadMore()
  }

  return {
    ...history,
    loadMore,
    refreshHistory,
    loadingMore: history.loadingMore || request === 'refreshing',
  }
}
