import { cache } from 'react'
import { serverApi } from './instance'
import type { ContentLimitsResponse } from '@/lib/content-limits'

export const getContentLimits = cache((): Promise<ContentLimitsResponse> =>
  serverApi.get<ContentLimitsResponse>('/api/v1/content-limits'),
)
