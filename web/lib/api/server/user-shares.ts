import type { VouchedLink, UrlVouchSummary } from '@/types/api-responses'
import { cache } from 'react'
import { returnNullForMissingEntity } from '@vouchington/api-client'
import type { PageInfo } from '@voucha/types/pagination'
import { serverApi } from './instance'
import { UNKNOWN_IDENTIFIER } from './unknown-identifier'

export interface SharesPage {
  shares_visibility: 'everyone' | 'users' | 'followers' | 'mutual_followers' | 'nobody'
  results: ({
    id: string
    shared_at: string
    note: string | null
  } & ({ title: string; path: string } | { unavailable: true }))[]
  page_info: PageInfo
}

export const getUserShares = cache(async (id: string, after?: string) =>
  returnNullForMissingEntity(
    serverApi.get<SharesPage>(`/api/v1/users/${encodeURIComponent(id)}/shares`, {
      searchParams: { after },
    }),
    UNKNOWN_IDENTIFIER,
  ),
)

export const getUserVouchedLinks = cache(async (id: string, after?: string) =>
  returnNullForMissingEntity(
    serverApi.get<{
      author_id: string
      results: (VouchedLink & { vouches: UrlVouchSummary })[]
      page_info: PageInfo
    }>(`/api/v1/users/${encodeURIComponent(id)}/vouched-links`, {
      searchParams: { after },
    }),
    UNKNOWN_IDENTIFIER,
  ),
)
