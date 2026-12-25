import { isUUID } from '@ts-shared/utils/validation-core'
import { cache } from 'react'
import { serverApi } from './instance'
import { returnNullForMissingEntity } from '@vouchington/api-client'
import type { AdminReviewQueueResponse } from '@/types/admin-review-queue'

type Crawler = {
  id: string
  hostname_id: string
  hostname: string
  description: string
  crawler_type: 'fetch' | 'automation'
  priority: number
  created_at: string
}

export const getCrawlers = cache(
  async (options?: {
    limit?: number
    after?: string
    headers?: Record<string, string>
  }): Promise<{
    results: Crawler[]
    page_info: { has_next_page: boolean; end_cursor: string | null }
  }> => {
    return serverApi.get('/api/v1/crawlers', {
      headers: options?.headers,
      searchParams: { limit: options?.limit, after: options?.after },
    })
  },
)

export const getCrawler = cache(
  async <T>(id: string, options?: { headers?: Record<string, string> }): Promise<T | null> => {
    if (!isUUID(id)) return null
    return returnNullForMissingEntity(serverApi.get<T>(`/api/v1/crawlers/${id}`, options))
  },
)

interface UrlDetail {
  id: string
  url: string
}

const fetchUrlSummaries = cache(async (ids: string) => {
  const page = await serverApi.get<{ results: UrlDetail[] }>('/api/v1/url-summaries', {
    searchParams: { ids },
  })
  return page.results
})

export async function getUrlsByIds(ids: string[]): Promise<UrlDetail[]> {
  return ids.length ? fetchUrlSummaries(ids.join(',')) : []
}

export const getAdminReviewQueue = cache(
  async (options?: {
    after?: string | null
    headers?: Record<string, string>
    limit?: number
  }): Promise<AdminReviewQueueResponse> => {
    return serverApi.get<AdminReviewQueueResponse>('/api/v1/posts/review-queue', {
      headers: options?.headers,
      searchParams: {
        after: options?.after ?? undefined,
        limit: options?.limit,
      },
    })
  },
)
