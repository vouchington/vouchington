'use client'

import { useEffect, useRef, useState } from 'react'
import onError from '@/lib/on-error'

interface Message {
  id: string
}
interface Page<M> {
  results: M[]
  page_info: { has_next_page: boolean; end_cursor: string | null }
}

export function useThreadMessages<M extends Message>({
  scope,
  initialMessages,
  initialHasMore,
  initialEndCursor,
  fetchPage,
  loadError,
}: {
  scope: string
  initialMessages: M[]
  initialHasMore: boolean
  initialEndCursor: string | null
  fetchPage: (after?: string) => Promise<Page<M>>
  loadError: string
}) {
  const [messages, setMessages] = useState(initialMessages)
  const [hasMore, setHasMore] = useState(initialHasMore)
  const [loadingMore, setLoadingMore] = useState(false)
  const [loadMoreError, setLoadMoreError] = useState<Error | null>(null)
  const endCursor = useRef(initialEndCursor)
  const generation = useRef(0)
  const loading = useRef(false)

  useEffect(() => {
    generation.current += 1
    return () => {
      generation.current += 1
    }
  }, [scope])

  async function handleLoadMore() {
    const cursor = endCursor.current
    if (!cursor || loading.current) return
    const current = generation.current
    loading.current = true
    setLoadingMore(true)
    setLoadMoreError(null)
    try {
      const page = await fetchPage(cursor)
      if (current !== generation.current) return
      setMessages(prev => {
        const seen = new Set(prev.map(m => m.id))
        const older = page.results.filter(m => {
          if (seen.has(m.id)) return false
          seen.add(m.id)
          return true
        })
        return [...older, ...prev]
      })
      setHasMore(page.page_info.has_next_page)
      endCursor.current = page.page_info.end_cursor
    } catch (err) {
      if (current !== generation.current) return
      setLoadMoreError(err instanceof Error ? err : new Error(String(err)))
      onError(err, { fallback: loadError })
    } finally {
      if (current === generation.current) {
        loading.current = false
        setLoadingMore(false)
      }
    }
  }

  // Called with the snapshot from before the write. The new message alone
  // cannot establish continuity with the previously loaded history.
  async function refreshLatest() {
    const current = generation.current
    try {
      const page = await fetchPage()
      if (current !== generation.current) return
      const fresh = new Map(page.results.map(m => [m.id, m]))
      const previous = new Set(messages.map(m => m.id))
      const connected = page.results.some(m => previous.has(m.id))
      if (!connected && page.page_info.has_next_page) {
        // A full page arrived between sends. Restart pagination here so the
        // gap can be loaded and ignore any older request using the old cursor.
        generation.current++
        endCursor.current = page.page_info.end_cursor
        setHasMore(true)
        loading.current = false
        setLoadingMore(false)
        setLoadMoreError(null)
      }
      setMessages(prev => {
        const combined = new Map(fresh)
        for (const m of prev) {
          if (!connected && page.page_info.has_next_page && previous.has(m.id)) continue
          if (!combined.has(m.id)) combined.set(m.id, m)
        }
        // Both endpoints use ascending conversation_messages UUID order.
        return [...combined.values()].toSorted((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
      })
    } catch (err) {
      // A failed read must never roll back or retry the committed send.
      if (current === generation.current) onError(err, { fallback: loadError })
    }
  }

  return {
    messages,
    setMessages,
    hasMore,
    loadingMore,
    loadMoreError,
    setLoadMoreError,
    handleLoadMore,
    refreshLatest,
  }
}
