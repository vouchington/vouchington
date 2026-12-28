import { createSharedRead } from '@/lib/shared-read'
import { serverApi } from './instance'
import type { ContentLimitsResponse } from '@/lib/content-limits'

export const getContentLimits = createSharedRead((): Promise<ContentLimitsResponse> =>
  serverApi.get<ContentLimitsResponse>('/api/v1/content-limits', {
    headers: { Cookie: '', 'x-voucha-request-kind': 'global-config' },
  }),
)
