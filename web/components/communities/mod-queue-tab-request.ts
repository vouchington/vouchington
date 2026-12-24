'use client'

import { useEffect, useEffectEvent } from 'react'

const POSTS_TAB_REQUEST_EVENT = 'voucha:mod-queue-posts-tab'

/**
 * Asks the community's moderation queue on this page to show its Posts tab. A link to the queue
 * can name the URL already shown, after `j`/`k` moved the queue elsewhere, so the URL alone cannot.
 */
export function requestPostsQueueTab(communitySlug: string): void {
  window.dispatchEvent(new CustomEvent(POSTS_TAB_REQUEST_EVENT, { detail: communitySlug }))
}

export function usePostsQueueTabRequest(communitySlug: string, onRequest: () => void): void {
  const handleRequest = useEffectEvent((event: Event) => {
    if ((event as CustomEvent<string>).detail === communitySlug) onRequest()
  })

  useEffect(() => {
    window.addEventListener(POSTS_TAB_REQUEST_EVENT, handleRequest)
    return () => window.removeEventListener(POSTS_TAB_REQUEST_EVENT, handleRequest)
  }, [])
}
