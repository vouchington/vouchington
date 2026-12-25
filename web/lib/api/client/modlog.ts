'use client'

import { clientApi } from './instance'
import type { CommunityModlogResponseBody } from '@/types/api-responses'

export function fetchCommunityModlog(
  idOrSlug: string,
  after?: string,
): Promise<CommunityModlogResponseBody> {
  return clientApi.get<CommunityModlogResponseBody>(`/api/v1/communities/${idOrSlug}/modlog`, {
    searchParams: { after },
  })
}
