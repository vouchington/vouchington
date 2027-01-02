import { cache } from 'react'
import { serverApi } from './instance'
import type { VouchedLinksPage, WebSearchResponseBody } from '@/types/api-responses'

export const getVouchedLinks = cache((query: string, sort: 'newest' | 'oldest') =>
  serverApi.get<VouchedLinksPage>('/api/v1/my/url-vouches', { searchParams: { query, sort } }),
)

interface GetOptions {
  searchParams?: Record<string, string | number | boolean | undefined>
  headers?: Record<string, string>
}

export const getWebSearch = cache(
  async (options: GetOptions = {}): Promise<WebSearchResponseBody> => {
    return serverApi.get<WebSearchResponseBody>('/api/v1/web-search', options)
  },
)
