'use client'

import { useEffect, useLayoutEffect, useRef } from 'react'
import { pageHasContinuation } from '@vouchington/api-client'
import { PaginatedListFooter } from './paginated-list-footer'
import { useConsecutiveEmptyPages } from './use-consecutive-empty-pages'

import { useInfiniteScrollRequest } from './use-infinite-scroll-request'

interface InfiniteScrollProps {
  manual?: boolean
  /** Count of visible rows after filtering and deduplication. */
  itemCount: number
  emptyState?: React.ReactNode
  hasNextPage: boolean
  endCursor: string | null
  onLoadMore: () => Promise<void | boolean>
  loadingMore?: boolean
  fetchError?: Error | null
  clearError?: () => void
  children: React.ReactNode
  /**
   * Reset key: when this value changes, the loaded-cursor guard is cleared so the
   * next page can be fetched again. Pass `pages[0]` from usePaginatedList so that
   * a filter/sort change (which replaces pages[0]) resets the guard automatically.
   */
  resetKey?: unknown
}

const NOOP_CLEAR_ERROR = () => undefined

export function InfiniteScroll({
  manual: manualOnly = false,
  hasNextPage,
  endCursor,
  onLoadMore,
  loadingMore = false,
  fetchError = null,
  clearError = NOOP_CLEAR_ERROR,
  children,
  resetKey,
  itemCount,
  emptyState,
}: InfiniteScrollProps) {
  const canContinue = pageHasContinuation({ has_next_page: hasNextPage, end_cursor: endCursor })
  const isEmpty = itemCount === 0
  const { autoLoadPaused, restart } = useConsecutiveEmptyPages(itemCount, endCursor, resetKey)
  const observerRef = useRef<HTMLDivElement>(null)
  const { pendingRequest, start } = useInfiniteScrollRequest(resetKey, loadingMore)
  const requestLoadRef = useRef<(manual: boolean) => void>(() => undefined)

  function requestLoad(manual: boolean) {
    const retryingFailure = manual && fetchError !== null
    if (!canContinue && !retryingFailure) return
    // After MAX_CONSECUTIVE_EMPTY_PAGES empty pages only an explicit "Load more" continues.
    if (!manual && (autoLoadPaused || fetchError)) return
    start(endCursor, retryingFailure, () => {
      if (manual) restart()
      return onLoadMore()
    })
  }

  useLayoutEffect(() => {
    requestLoadRef.current = requestLoad
  })

  // Tracks whether the user has scrolled at least once. Used as a gate to prevent
  // the IO from loading the next page on initial render when the sentinel happens
  // to be in the viewport (e.g. story clustering reduces 25 raw items to ~6-10
  // visible clusters, leaving the sentinel just barely on-screen).
  const hasScrolledRef = useRef(false)

  useEffect(() => {
    if (
      manualOnly ||
      !canContinue ||
      loadingMore ||
      autoLoadPaused ||
      fetchError ||
      !observerRef.current
    )
      return undefined

    const element = observerRef.current
    // An empty list has nothing to scroll, so the next page is requested without a scroll.
    if (isEmpty) hasScrolledRef.current = true
    let active = true
    const observer = new IntersectionObserver(
      entries => {
        // A starved main thread delivers several measurements in one callback, oldest first
        // (for example "not intersecting" from a re-observe, then "intersecting" after the
        // scroll). Only the newest says where the sentinel is now: reading the oldest drops the
        // transition, and the sentinel never reports again while it stays in view.
        if (!active || !entries.at(-1)?.isIntersecting || !hasScrolledRef.current) return
        const pending = pendingRequest.current
        if (pending?.blocking && pending.cursor !== endCursor) {
          pending.reobserve = reobserve
          return
        }
        requestLoadRef.current(false)
      },
      { threshold: 0.1 },
    )

    // The sentinel can intersect for a new cursor before the previous load promise settles.
    // Ask the observer for a fresh measurement when that promise releases the request guard.
    function reobserve() {
      if (!active) return
      observer.unobserve(element)
      observer.observe(element)
    }

    // One-shot scroll listener: open the gate on first user scroll, then re-observe
    // so the IO callback fires immediately with the current intersection state.
    const onScroll = () => {
      hasScrolledRef.current = true
      window.removeEventListener('scroll', onScroll, true)
      reobserve()
    }
    window.addEventListener('scroll', onScroll, { capture: true, passive: true })

    // Defer observe() until after the next paint so the initial content has fully laid
    // out before we check intersection. Without this, observe() fires the callback on
    // the next microtask when the sentinel is already in the viewport — but this can
    // race with layout settling (e.g. story clustering reduces 25 items to ~6-10 visible
    // clusters, and the sentinel appears in-viewport before the full height is established).
    const rafId = requestAnimationFrame(() => {
      observer.observe(element)
      // If the document isn't scrollable after initial layout (content fits in the
      // viewport), the user can never emit a scroll event to open the gate. Open it
      // here so pagination still works for short result sets.
      if (document.documentElement.scrollHeight <= window.innerHeight) {
        hasScrolledRef.current = true
        window.removeEventListener('scroll', onScroll, true)
      }
    })

    return () => {
      active = false
      cancelAnimationFrame(rafId)
      window.removeEventListener('scroll', onScroll, true)
      observer.unobserve(element)
      observer.disconnect()
    }
    // A query reset needs a fresh intersection check even if it reuses the previous cursor.
  }, [
    manualOnly,
    canContinue,
    endCursor,
    fetchError,
    resetKey,
    isEmpty,
    autoLoadPaused,
    loadingMore,
    pendingRequest,
  ])

  return (
    <>
      {isEmpty && emptyState !== undefined
        ? !canContinue && !fetchError
          ? emptyState
          : null
        : children}
      <PaginatedListFooter
        fetchError={fetchError}
        sentinelRef={observerRef}
        canLoadMore={canContinue || Boolean(fetchError)}
        loadingMore={loadingMore}
        clearError={clearError}
        loadMore={() => requestLoad(true)}
        mode={canContinue ? 'continuation' : 'retry-only'}
      />
    </>
  )
}
