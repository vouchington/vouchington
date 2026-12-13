'use client'

import { createContext, useContext, useEffect } from 'react'
import type { HackerNewsConfig } from '@/lib/hacker-news-config'

export const HackerNewsConfigContext = createContext<HackerNewsConfig>({
  references_visible: true,
  post_time_range_cap: '1y',
})

export const HackerNewsReferenceRefreshGenerationContext = createContext(0)

export const HackerNewsSubscriptionContext = createContext<(() => () => void) | null>(null)

function useHackerNewsSubscription() {
  const subscribe = useContext(HackerNewsSubscriptionContext)
  useEffect(() => subscribe?.(), [subscribe])
}

export function useHackerNewsConfig() {
  useHackerNewsSubscription()
  return useContext(HackerNewsConfigContext)
}

export function useHackerNewsReferenceRefreshGeneration() {
  useHackerNewsSubscription()
  return useContext(HackerNewsReferenceRefreshGenerationContext)
}
