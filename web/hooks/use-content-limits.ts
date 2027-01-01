'use client'

import { useContext } from 'react'
import { ContentLimitsContext } from '@/components/content-limits/content-limits-context'
import type { ContentLimitsResponse } from '@/lib/content-limits'

/**
 * The server's configured content caps, read once by the root layout. Null only when that read
 * failed. Forms then rely on server enforcement and reader pagination uses bounded defaults.
 */
export function useContentLimits(): ContentLimitsResponse | null {
  return useContext(ContentLimitsContext)
}
