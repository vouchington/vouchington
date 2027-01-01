import { cache } from 'react'
import { serverApi } from './instance'
import type { VouchedLinksPage, WebSearchResponseBody } from '@/types/api-responses'

export function getVouchedLinks(searchParams: { query: string; sort: 'newest' | 'oldest' }) {
  return serverApi.get<VouchedLinksPage>('/api/v1/my/url-vouches', { searchParams })
}

interface GetOptions {
  searchParams?: Record<string, string | number | boolean | undefined>
  headers?: Record<string, string>
}

export const getWebSearch = cache(
  async (options: GetOptions = {}): Promise<WebSearchResponseBody> => {
    return serverApi.get<WebSearchResponseBody>('/api/v1/web-search', options)
  },
)
