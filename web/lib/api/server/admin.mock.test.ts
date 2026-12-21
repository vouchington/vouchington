import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getCrawlers, getCrawler, getUrlsByIds } from './admin'
import { ApiError } from '@vouchington/api-client'

const { mockGet } = vi.hoisted(() => ({
  mockGet: vi.fn<VitestLooseMock>(),
}))

vi.mock(
  import('./instance'),
  () =>
    ({
      serverApi: {
        get: mockGet,
      },
    }) as unknown as typeof import('./instance'),
)

describe('admin server api helpers', () => {
  beforeEach(() => {
    mockGet.mockReset()
    mockGet.mockResolvedValue(null)
  })

  it('skips empty selections and fetches all related URLs in one request', async () => {
    expect(await getUrlsByIds([])).toEqual([])
    const results = [{ id: 'a', url: 'https://example.com' }]
    mockGet.mockResolvedValue({ results })
    expect(await getUrlsByIds(['a', 'b'])).toEqual(results)
    expect(mockGet).toHaveBeenCalledExactlyOnceWith('/api/v1/url-summaries', {
      searchParams: { ids: 'a,b' },
    })
  })

  describe('getCrawlers', () => {
    it('calls serverApi.get with the crawlers endpoint and no options', async () => {
      mockGet.mockResolvedValue({
        results: [],
        page_info: { has_next_page: false, end_cursor: null },
      })
      await getCrawlers()

      expect(mockGet).toHaveBeenCalledWith('/api/v1/crawlers', {
        headers: undefined,
        searchParams: { limit: undefined, after: undefined },
      })
    })

    it('calls serverApi.get with limit and after when provided', async () => {
      mockGet.mockResolvedValue({
        results: [],
        page_info: { has_next_page: false, end_cursor: null },
      })
      await getCrawlers({ limit: 10, after: 'cursor-1' })

      expect(mockGet).toHaveBeenCalledWith('/api/v1/crawlers', {
        headers: undefined,
        searchParams: { limit: 10, after: 'cursor-1' },
      })
    })
  })

  describe('getCrawler', () => {
    it('calls serverApi.get with the crawler id', async () => {
      await getCrawler('019f0000-0000-7000-8000-000000000001')

      expect(mockGet).toHaveBeenCalledWith(
        '/api/v1/crawlers/019f0000-0000-7000-8000-000000000001',
        undefined,
      )
    })

    it('returns null when the crawler is not found', async () => {
      mockGet.mockRejectedValue(new ApiError('Not found', 404))

      const result = await getCrawler('019f0000-0000-7000-8000-000000000001')

      expect(result).toBeNull()
    })
  })
})
