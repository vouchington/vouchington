import type { VouchedLink, UrlVouchSummary } from '@/types/api-responses'
import { cache } from 'react'
import { returnNullForMissingEntity } from '@vouchington/api-client'
import type { PageInfo } from '@voucha/types/pagination'
import type { CardEntities } from '@/types/api-responses/lists'
import type { PostType } from '@/types/posts'
import { serverApi } from './instance'
import { UNKNOWN_IDENTIFIER } from './unknown-identifier'

export type ProfileShare = {
  id: string
  shared_at: string
  note: string | null
} & (
  | { entity_id: string; entity_type: 'rss_feed_item'; title: string }
  | {
      entity_id: string
      entity_type: 'post'
      post_type: Exclude<PostType, 'comment' | 'topic_recommendation'>
      title: string
    }
  | { unavailable: true }
)

export type SharesPage = CardEntities & {
  shares_visibility: 'everyone' | 'users' | 'followers' | 'mutual_followers' | 'nobody'
  results: ProfileShare[]
  page_info: PageInfo
}

export const getUserShares = cache(async (id: string, after: string | undefined, limit: number) =>
  returnNullForMissingEntity(
    serverApi.get<SharesPage>(`/api/v1/users/${encodeURIComponent(id)}/shares`, {
      searchParams: { after, limit },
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
