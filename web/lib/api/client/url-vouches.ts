'use client'

import type { UrlVouchResponseBody } from '@/types/api-responses'
import { clientApi } from './instance'

export function vouchForLink(url: string, note?: string): Promise<UrlVouchResponseBody> {
  return clientApi.post<UrlVouchResponseBody>('/api/v1/my/url-vouches', {
    url,
    ...(note ? { note } : {}),
  })
}

export function editVouchNote(id: string, note: string | null): Promise<void> {
  return clientApi.patch(`/api/v1/my/url-vouches/${id}/note`, { note })
}
