'use client'

import { useCallback, useEffect, useEffectEvent, useRef, useState } from 'react'
import { markRssItemsRead } from '@/lib/api/client/bookmarks'
import { useTranslations } from '@/lib/i18n/use-translations'
import onError from '@/lib/on-error'

const BATCH_SIZE = 25
const BATCH_DELAY_MS = 200

export function useInlineReadBatches() {
  const t = useTranslations()
  const [marked, setMarked] = useState<ReadonlySet<string>>(new Set())
  const pending = useRef(new Set<string>())
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const mounted = useRef(false)
  const inFlight = useRef(false)

  const flush = useCallback(
    function flush() {
      if (timer.current !== null) clearTimeout(timer.current)
      timer.current = null
      if (!mounted.current || inFlight.current || pending.current.size === 0) return
      const ids = [...pending.current].slice(0, BATCH_SIZE)
      for (const id of ids) pending.current.delete(id)
      inFlight.current = true
      markRssItemsRead(ids)
        .then(saved => {
          if (mounted.current && saved.length > 0)
            setMarked(previous => new Set([...previous, ...saved]))
        })
        .catch((err: unknown) => {
          if (mounted.current)
            onError(err, {
              fallback: t('extracted.api.errorHelpers.anErrorOccurredPleaseTryAgain_9c170dda'),
            })
        })
        .finally(() => {
          inFlight.current = false
          flush()
        })
    },
    [t],
  )

  const flushOnPageHide = useEffectEvent(flush)
  useEffect(() => {
    mounted.current = true
    window.addEventListener('pagehide', flushOnPageHide)
    return () => {
      mounted.current = false
      window.removeEventListener('pagehide', flushOnPageHide)
      if (timer.current !== null) clearTimeout(timer.current)
      timer.current = null
    }
  }, [])

  function enqueue(id: string) {
    pending.current.add(id)
    if (pending.current.size >= BATCH_SIZE) flush()
    else if (timer.current === null) timer.current = setTimeout(flush, BATCH_DELAY_MS)
  }

  return { marked, enqueue }
}
