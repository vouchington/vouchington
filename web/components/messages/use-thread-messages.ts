'use client'

import { useEffect, useRef, useState } from 'react'
import { useTranslations } from '@/lib/i18n/use-translations'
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
  fetchPage: (options: { after: string } | { consistency: 'primary' }) => Promise<Page<M>>
  loadError: string
}) {
  const t = useTranslations()
  const [refreshError, setRefreshError] = useState<string | null>(null)
  const [refreshing, setRefreshing] = useState(false)
  const refreshId = useRef(0)
  // Only a server page proves continuity. A locally appended send can follow a failed read.
  const newestLoaded = useRef(initialMessages.at(-1)?.id)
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
      const page = await fetchPage({ after: cursor })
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

  async function refreshLatest() {
    const current = generation.current
    const request = ++refreshId.current
    setRefreshing(true)
    try {
      const page = await fetchPage({ consistency: 'primary' })
      if (current !== generation.current || request !== refreshId.current) return
      setRefreshError(null)
      const fresh = new Map(page.results.map(m => [m.id, m]))
      const connected = newestLoaded.current !== undefined && fresh.has(newestLoaded.current)
      newestLoaded.current = page.results.at(-1)?.id
      const gap = !connected && page.page_info.has_next_page
      if (gap) {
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
          if (gap && page.results[0] && m.id < page.results[0].id) continue
          if (!combined.has(m.id)) combined.set(m.id, m)
        }
        // Both endpoints use ascending conversation_messages UUID order.
        return [...combined.values()].toSorted((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
      })
    } catch (err) {
      // A failed read must never roll back or retry the committed send.
      if (current !== generation.current || request !== refreshId.current) return
      setRefreshError(
        onError(err, { fallback: t('shared.requestError.threadRefresh'), display: 'inline' }),
      )
    } finally {
      if (request === refreshId.current) setRefreshing(false)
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
    refreshError,
    refreshing,
  }
}
