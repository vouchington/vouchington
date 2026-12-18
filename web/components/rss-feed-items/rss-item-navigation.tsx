'use client'

import { useSearchParams } from 'next/navigation'
import { useMemo, type ReactNode, useCallback, useEffect, useRef, useState } from 'react'
import { useTranslations } from '@/lib/i18n/use-translations'
import onError from '@/lib/on-error'
import { RSS_ITEM_PARAM } from '@/lib/rss-item-modal'

import { Navigation } from './rss-item-navigation-context'
// Removing rss_item must unmount the local navigation state, even when Next
// reuses the cached route tree for a subsequent click on the same article.
export function RssItemRoute({ children }: { children: ReactNode }) {
  const params = useSearchParams()
  return params?.has(RSS_ITEM_PARAM) ? children : null
}

export function RssItemNavigation({
  children,
  loadItemAction,
}: {
  children: ReactNode
  loadItemAction: (id: string) => Promise<ReactNode>
}) {
  const t = useTranslations()
  const [item, setItem] = useState<ReactNode>()
  const [error, setError] = useState<string>()
  const [closed, setClosed] = useState(false)
  const request = useRef({ sequence: 0 })
  useEffect(() => {
    const pending = request.current
    return () => {
      pending.sequence++
    }
  }, [])

  const push = useCallback(
    (url: string) => {
      const current = ++request.current.sequence
      const id = new URL(url, window.location.href).searchParams.get(RSS_ITEM_PARAM)
      setError(undefined)
      if (!id) {
        setClosed(true)
        window.history.replaceState(null, '', url)
        return
      }

      async function navigate(itemId: string) {
        try {
          const next = await loadItemAction(itemId)
          if (current !== request.current.sequence) return
          if (!next) throw new Error('RSS item unavailable')
          window.history.replaceState(null, '', url)
          setItem(next)
        } catch (err) {
          if (current !== request.current.sequence) return
          setError(
            onError(err, {
              fallback: t('extracted.api.errorHelpers.anErrorOccurredPleaseTryAgain_9c170dda'),
            }),
          )
        }
      }
      void navigate(id)
    },
    [loadItemAction, t],
  )

  const value = useMemo(() => ({ push, error }), [push, error])
  if (closed) return null
  return <Navigation value={value}>{item ?? children}</Navigation>
}
