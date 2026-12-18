'use client'

import type { ReactNode } from 'react'
import type { ContentLimitsResponse } from '@/lib/content-limits'
import { ContentLimitsContext } from './content-limits-context'

/** Shares the content caps the root layout read once per render with every client form. */
export function ContentLimitsProvider({
  limits,
  children,
}: {
  limits: ContentLimitsResponse | null
  children: ReactNode
}) {
  return <ContentLimitsContext.Provider value={limits}>{children}</ContentLimitsContext.Provider>
}
