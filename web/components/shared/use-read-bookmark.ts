'use client'

import { useEffect, useRef, useState } from 'react'
import { bookmarkEntity, unbookmarkEntity } from '@/lib/api/client/bookmarks'
import { useOptionalAuth } from '@/lib/auth/context'
import { useTranslations } from '@/lib/i18n/use-translations'
import onError from '@/lib/on-error'

export type ReadEntity = 'post' | 'rss_feed_item'
const READ_BOOKMARK_EVENT = 'read-bookmark-change'

class ReadBookmarkChange extends Event {
  readonly detail: { key: string; read: boolean }

  constructor(detail: { key: string; read: boolean }) {
    super(READ_BOOKMARK_EVENT)
    this.detail = detail
  }
}

export function useReadBookmark(type: ReadEntity, id: string, initialRead: boolean) {
  const currentUser = useOptionalAuth()?.currentUser
  const t = useTranslations()
  const key = `${currentUser?.id}:${type}:${id}`
  const [local, setLocal] = useState<{ key: string; read: boolean }>()
  const pending = useRef(false)
  const read = !!currentUser && (local?.key === key ? local.read : initialRead)

  useEffect(() => {
    function receive(event: Event) {
      if (event instanceof ReadBookmarkChange && event.detail.key === key) setLocal(event.detail)
    }
    window.addEventListener(READ_BOOKMARK_EVENT, receive)
    return () => window.removeEventListener(READ_BOOKMARK_EVENT, receive)
  }, [key])

  async function setRead(next: boolean) {
    if (!currentUser || pending.current || read === next) return
    pending.current = true
    try {
      if (next) await bookmarkEntity(type, id, 'read')
      else await unbookmarkEntity(type, id, 'read')
      const detail = { key, read: next }
      setLocal(detail)
      window.dispatchEvent(new ReadBookmarkChange(detail))
    } catch (err) {
      onError(err, {
        fallback: t('extracted.api.errorHelpers.anErrorOccurredPleaseTryAgain_9c170dda'),
      })
    } finally {
      pending.current = false
    }
  }

  return { read, setRead, isAuthenticated: !!currentUser }
}
