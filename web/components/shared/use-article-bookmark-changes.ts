'use client'

import { useEffect, useState } from 'react'
import { useOptionalAuth } from '@/lib/auth/context'
import { subscribeBookmarkToggles } from './bookmark-toggle-updates'
import { subscribeReadBookmarks } from './read-bookmark-updates'

type Changes = Record<string, Record<string, boolean>>

const NO_CHANGES: Changes = {}

/** Saves, hides and read marks of articles stored since this list mounted, by article id. */
export function useArticleBookmarkChanges(): Changes {
  const viewerId = useOptionalAuth()?.currentUser?.id
  const [stored, setStored] = useState({ viewerId, changes: NO_CHANGES })

  useEffect(() => {
    function record(id: string, predicate: string, active: boolean) {
      setStored(previous => {
        const changes = previous.viewerId === viewerId ? previous.changes : NO_CHANGES
        return { viewerId, changes: { ...changes, [id]: { ...changes[id], [predicate]: active } } }
      })
    }
    const stopToggles = subscribeBookmarkToggles(change => {
      if (change.entityType === 'rss_feed_item')
        record(change.entityId, change.predicate, change.active)
    })
    const stopReads = subscribeReadBookmarks(change => {
      if (change.type === 'rss_feed_item' && change.viewerId === viewerId)
        record(change.id, 'read', change.read)
    })
    return () => {
      stopToggles()
      stopReads()
    }
  }, [viewerId])

  return stored.viewerId === viewerId ? stored.changes : NO_CHANGES
}
