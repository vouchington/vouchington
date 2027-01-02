'use client'

import { useCallback, useEffect, useEffectEvent, useRef, useState } from 'react'
import {
  saveInlineReadBatch,
  subscribeReadBookmarks,
} from '@/components/shared/read-bookmark-updates'
import { useContentLimits } from '@/hooks/use-content-limits'
import { useTranslations } from '@/lib/i18n/use-translations'
import onError from '@/lib/on-error'
import { DEFAULT_READER_LIMITS } from '@ts-shared/utils/reader-limits'

export function useInlineReadBatches(viewerId: string | undefined, batchLimit?: number) {
  const t = useTranslations()
  const { read_batch_size, read_delay_ms } = useContentLimits()?.reader ?? DEFAULT_READER_LIMITS
  const [marked, setMarked] = useState<ReadonlySet<string>>(new Set())
  const add = useRef<((id: string) => void) | null>(null)
  const reportError = useEffectEvent((err: unknown, disposed: boolean) => {
    onError(err, {
      display: disposed ? 'inline' : 'toast',
      fallback: t('extracted.api.errorHelpers.anErrorOccurredPleaseTryAgain_9c170dda'),
    })
  })

  useEffect(() => {
    if (!viewerId) return
    const batchSize =
      batchLimit && Number.isSafeInteger(batchLimit)
        ? Math.max(1, Math.min(read_batch_size, batchLimit))
        : read_batch_size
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
      const ids = [...pending].slice(0, batchSize)
      for (const id of ids) pending.delete(id)
      return saveInlineReadBatch(viewerId, ids).catch((err: unknown) => {
        reportError(err, disposed)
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
      if (pending.size >= batchSize) flush()
      else timer ??= setTimeout(flush, read_delay_ms)
    }
    window.addEventListener('pagehide', drain)
    return () => {
      disposed = true
      add.current = null
      window.removeEventListener('pagehide', drain)
      unsubscribe()
      drain()
    }
  }, [viewerId, batchLimit, read_batch_size, read_delay_ms])

  const enqueue = useCallback((id: string) => add.current?.(id), [])
  return { marked, enqueue }
}
