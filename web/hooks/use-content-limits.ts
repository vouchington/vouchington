'use client'

import { useContext } from 'react'
import { ContentLimitsContext } from '@/components/content-limits/content-limits-context'
import type { ContentLimitsResponse } from '@/lib/content-limits'

/**
 * The server's configured content caps, read once by the root layout. Null only when that read
 * failed; callers then apply no client-side cap, and the server still rejects an over-cap write
 * with a coded error.
 */
export function useContentLimits(): ContentLimitsResponse | null {
  return useContext(ContentLimitsContext)
}
