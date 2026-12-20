import { getPaginatedQueryKey } from '@vouchington/api-client/paginated-list'
import { useLayoutEffect, useRef, type MouseEvent } from 'react'
import { usePaginatedList, type PaginatedListParams } from '@/hooks/use-paginated-list'
import { getPaginatedPage } from '@/lib/api/client'
import { useOptionalAuth } from '@/lib/auth/context'
import type { PostsResponseBody } from '@/types/api-responses'

interface Position {
  depth: number
  index: number
  top: number
}

// Only the router's original first-page object can recover these references.
// A full document return has just the position and follows fresh cursors.
const continuations = new WeakMap<
  PostsResponseBody,
  {
    viewer: string | null
    query: string
    pages: Map<string, PostsResponseBody>
  }
>()

export function usePostListReturn(
  data: PostsResponseBody,
  endpoint: string,
  params: PaginatedListParams,
) {
  const list = useRef<HTMLDivElement>(null)
  const viewer = useOptionalAuth()?.currentUser?.id ?? null
  const query = getPaginatedQueryKey(endpoint, params)
  const restoreStarted = useRef(false)
  const pending = useRef<(Position & { key: symbol }) | null>(null)
  const pagination = usePaginatedList(data, endpoint, params, {
    async fetchPage(path, request) {
      const saved = continuations.get(data)
      if (
        pending.current &&
        saved?.viewer === viewer &&
        saved.query === query &&
        typeof request.after === 'string'
      ) {
        const page = saved.pages.get(request.after)
        if (page) return page
      }
      return getPaginatedPage<PostsResponseBody>(path, request)
    },
  })
  const { pages, resetKey, loadingMore, fetchError, hasNextPage, endCursor, loadMore } = pagination

  function remember(event: MouseEvent<HTMLDivElement>) {
    if (pages.length < 2 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    const link = event.target instanceof Element && event.target.closest('a[href]')
    if (
      !(link instanceof HTMLAnchorElement) ||
      link.target === '_blank' ||
      link.origin !== location.origin
    )
      return
    const cards = Array.from(event.currentTarget.children)
    const index = cards.findIndex(card => card.contains(link))
    const card = cards[index]
    if (!card) return
    const position: Position = { depth: pages.length, index, top: card.getBoundingClientRect().top }
    history.replaceState({ ...history.state, postListPosition: position }, '')
    const byCursor = new Map<string, PostsResponseBody>()
    for (const [i, page] of pages.entries()) {
      const cursor = pages[i - 1]?.page_info.end_cursor
      if (cursor) byCursor.set(cursor, page)
    }
    continuations.set(data, { viewer, query, pages: byCursor })
  }

  useLayoutEffect(() => {
    if (!endpoint || restoreStarted.current) return
    const position: Position | undefined = history.state?.postListPosition
    if (position) {
      restoreStarted.current = true
      pending.current = { ...position, key: resetKey }
    }
  }, [endpoint, resetKey])

  useLayoutEffect(() => {
    const target = pending.current
    if (!target) return
    if (target.key !== resetKey || fetchError) {
      pending.current = null
      return
    }
    if (pages.length < target.depth && hasNextPage && endCursor) {
      if (!loadingMore) void loadMore()
      return
    }
    const card = list.current?.children[target.index]
    pending.current = null
    if (!card) return
    // The first jump brings skipped cards into the rendering range. Their
    // measured heights replace intrinsic placeholders during subsequent layouts.
    const align = () => {
      if (!card.isConnected) return
      const delta = card.getBoundingClientRect().top - target.top
      if (Math.abs(delta) >= 1) window.scrollBy({ top: delta, behavior: 'instant' })
    }
    align()
    requestAnimationFrame(() => {
      align()
      requestAnimationFrame(align)
    })
  })

  return { pagination, list, remember }
}
