'use client'

import { useEffect, useRef, useState } from 'react'
import { useOptionalAuth } from '@/lib/auth/context'
import { useTranslations } from '@/lib/i18n/use-translations'
import onError from '@/lib/on-error'
import {
  saveReadBookmark,
  subscribeReadBookmarks,
  type ReadEntity,
  type ReadChange,
} from './read-bookmark-updates'
export type { ReadEntity } from './read-bookmark-updates'

export function useReadBookmark(type: ReadEntity, id: string, initialRead: boolean) {
  const currentUser = useOptionalAuth()?.currentUser
  const t = useTranslations()
  const viewerId = currentUser?.id
  const canMarkRead = !!currentUser && !currentUser.isSuspended
  const [local, setLocal] = useState<ReadChange>()
  const pending = useRef(false)
  const subscription = useRef<symbol | null>(null)
  const changed = local?.viewerId === viewerId && local?.type === type && local.id === id
  const read = !!currentUser && (changed ? local.read : initialRead)

  useEffect(() => {
    subscription.current = Symbol('read bookmark')
    const unsubscribe = subscribeReadBookmarks(change => {
      if (change.viewerId === viewerId && change.type === type && change.id === id) setLocal(change)
    })
    return () => {
      subscription.current = null
      unsubscribe()
    }
  }, [viewerId, type, id])

  async function setRead(next: boolean) {
    if (!currentUser || (next && !canMarkRead) || pending.current || read === next) return
    const owner = subscription.current
    pending.current = true
    try {
      await saveReadBookmark({ viewerId: currentUser.id, type, id, read: next })
    } catch (err) {
      onError(err, {
        display: owner && subscription.current === owner ? 'toast' : 'inline',
        fallback: t('extracted.api.errorHelpers.anErrorOccurredPleaseTryAgain_9c170dda'),
      })
    } finally {
      pending.current = false
    }
  }

  return {
    read,
    setRead,
    manuallyUnread: changed && !read,
    canMarkRead,
    isAuthenticated: !!currentUser,
  }
}
