'use client'

import type { ReactNode } from 'react'
import type { HackerNewsConfig } from '@/lib/hacker-news-config'
import { HackerNewsConfigContext } from './hacker-news-config-context'

export function HackerNewsConfigProvider({
  initialConfig,
  children,
}: {
  initialConfig: HackerNewsConfig
  children: ReactNode
}) {
  return (
    <HackerNewsConfigContext.Provider value={initialConfig}>
      {children}
    </HackerNewsConfigContext.Provider>
  )
}
