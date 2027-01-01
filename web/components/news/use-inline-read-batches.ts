'use client'

import { useCallback, useEffect, useEffectEvent, useRef, useState } from 'react'
import {
  saveInlineReadBatch,
  subscribeReadBookmarks,
} from '@/components/shared/read-bookmark-updates'
import { useTranslations } from '@/lib/i18n/use-translations'
import onError from '@/lib/on-error'

// Used only when a listing carries no settings, which signed-in listings always do.
const FALLBACK_BATCH_SIZE = 25
const FALLBACK_BATCH_DELAY_MS = 200

export function useInlineReadBatches(
  viewerId: string | undefined,
  batchLimit = FALLBACK_BATCH_SIZE,
  batchDelayMs = FALLBACK_BATCH_DELAY_MS,
) {
  const t = useTranslations()
  const [marked, setMarked] = useState<ReadonlySet<string>>(new Set())
  const add = useRef<((id: string) => void) | null>(null)
  const reportError = useEffectEvent((err: unknown) => {
    onError(err, {
      fallback: t('extracted.api.errorHelpers.anErrorOccurredPleaseTryAgain_9c170dda'),
    })
  })

  useEffect(() => {
    if (!viewerId) return
    const pending = new Set<string>()
    const cleared = new Set<string>()
    let timer: ReturnType<typeof setTimeout> | undefined
    let busy = false
    let disposed = false

    const unsubscribe = subscribeReadBookmarks(change => {
      if (change.viewerId !== viewerId || change.type !== 'rss_feed_item') return
      pending.delete(change.id)
      if (change.read) cleared.delete(change.id)
      else cleared.add(change.id)
      setMarked(previous => {
        if (previous.has(change.id) === change.read) return previous
        const next = new Set(previous)
        if (change.read) next.add(change.id)
        else next.delete(change.id)
        return next
      })
    })

    const sendNext = () => {
      const ids = [...pending].slice(0, batchLimit)
      for (const id of ids) pending.delete(id)
      return saveInlineReadBatch(viewerId, ids).catch((err: unknown) => {
        if (!disposed) reportError(err)
      })
    }

    function flush() {
      clearTimeout(timer)
      timer = undefined
      if (busy || disposed || pending.size === 0) return
      busy = true
      void sendNext().finally(() => {
        busy = false
        flush()
      })
    }

    // Start every outstanding keepalive request before the document can disappear. An existing
    // in-flight batch has already removed its own IDs and must not hold up the remaining chunks.
    function drain() {
      clearTimeout(timer)
      timer = undefined
      while (pending.size > 0) void sendNext()
    }

    add.current = id => {
      if (cleared.has(id)) return
      pending.add(id)
      if (pending.size >= batchLimit) flush()
      else timer ??= setTimeout(flush, batchDelayMs)
    }
    window.addEventListener('pagehide', drain)
    return () => {
      disposed = true
      add.current = null
      window.removeEventListener('pagehide', drain)
      unsubscribe()
      drain()
    }
  }, [viewerId, batchLimit, batchDelayMs])

  const enqueue = useCallback((id: string) => add.current?.(id), [])
  return { marked, enqueue }
}
