'use client'

import {
  usePaginatedList as usePackagePaginatedList,
  type PaginatedData,
  type PaginatedListParams,
  type PaginatedPageFetcher,
} from '@vouchington/api-client/paginated-list'
import { useLayoutEffect, useRef, useState } from 'react'
import { getPaginatedPage } from '@/lib/api/client'
import { useOptionalAuth } from '@/lib/auth/context'

export type { PaginatedListParams }

interface UsePaginatedListOptions<T> {
  loadPage?: (after: string) => Promise<T>
  fetchPage?: PaginatedPageFetcher<T>
}

/** Cursor-page accumulation that continues through the app's paginated API client by default. */
export function usePaginatedList<T extends PaginatedData>(
  initialData: T,
  endpoint: string,
  params: PaginatedListParams,
  { loadPage, fetchPage }: UsePaginatedListOptions<T> = {},
) {
  const pagination = usePackagePaginatedList(initialData, endpoint, params, {
    ...(loadPage ? { loadPage } : {}),
    fetchPage:
      fetchPage ?? (loadPage ? undefined : (path, query) => getPaginatedPage<T>(path, query)),
  } as Parameters<typeof usePackagePaginatedList<T>>[3])
  // The package shares fetchError between continuation and refresh. Retain the first-page
  // loader for a refresh retry, including when the error came from a later cursor.
  const query = pagination.resetKey
  const currentQuery = useRef(query)
  const latestRefresh = useRef<symbol | null>(null)
  const retryRefresh = useRef<(() => Promise<T>) | null>(null)
  const [retrying, setRetrying] = useState<symbol | null>(null)

  useLayoutEffect(() => {
    currentQuery.current = query
    latestRefresh.current = null
    retryRefresh.current = null
  }, [query])

  async function runRefresh(first: () => Promise<T>) {
    const request = Symbol('loaded page refresh')
    latestRefresh.current = request
    await pagination.refreshLoadedPages(first)
    if (latestRefresh.current !== request) return false
    retryRefresh.current = first
    return true
  }

  async function refreshLoadedPages(first: () => Promise<T>) {
    if (currentQuery.current !== query) return
    setRetrying(null)
    await runRefresh(first)
  }

  async function loadMore() {
    if (currentQuery.current !== query || retrying === query) return false
    const retry = pagination.fetchError && retryRefresh.current
    if (!retry) {
      retryRefresh.current = null
      return pagination.loadMore()
    }
    setRetrying(query)
    if (await runRefresh(retry)) setRetrying(null)
    // A refresh did not consume the continuation cursor.
    return false
  }

  const viewerId = useOptionalAuth()?.currentUser?.id ?? null
  const previousViewerId = useRef(viewerId)
  const pendingViewerRefresh = useRef(false)
  const resetKeyBeforeViewerReset = useRef(pagination.resetKey)
  const fetchFirstPage = () =>
    fetchPage ? fetchPage(endpoint, params) : getPaginatedPage<T>(endpoint, params)

  useLayoutEffect(() => {
    if (previousViewerId.current !== viewerId) {
      previousViewerId.current = viewerId
      pendingViewerRefresh.current = true
      resetKeyBeforeViewerReset.current = pagination.resetKey
      pagination.resetToFirstPage(initialData)
      return
    }
    if (pendingViewerRefresh.current && pagination.resetKey !== resetKeyBeforeViewerReset.current) {
      pendingViewerRefresh.current = false
      if (endpoint && (!loadPage || fetchPage)) void runRefresh(fetchFirstPage)
    }
  })

  return {
    ...pagination,
    loadMore,
    refreshLoadedPages,
    loadingMore: pagination.loadingMore || retrying === query,
  }
}
