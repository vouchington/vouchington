'use client'

import type { UrlVouchResponseBody } from '@/types/api-responses'
import { clientApi } from './instance'

export function vouchForLink(url: string): Promise<UrlVouchResponseBody> {
  return clientApi.post<UrlVouchResponseBody>('/api/v1/my/url-vouches', { url })
}
