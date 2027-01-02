import { beforeEach, describe, expect, it, vi } from 'vitest'

const { mockGet } = vi.hoisted(() => ({
  mockGet: vi.fn<VitestLooseMock>(),
}))

vi.mock(
  import('../instance'),
  () =>
    ({
      serverApi: {
        get: mockGet,
      },
    }) as unknown as typeof import('../instance'),
)

vi.mock<typeof import('react')>(import('react'), async importOriginal => {
  const actual = await importOriginal<typeof import('react')>()
  return {
    ...actual,
    cache: ((fn: (...args: never[]) => unknown) => fn) as unknown as typeof actual.cache,
  }
})

import { ApiError } from '@vouchington/api-client'
import { getFollowedLists, getList, getMyLists } from '../lists'

describe('lists server api helpers', () => {
  beforeEach(() => {
    mockGet.mockReset()
  })

  describe('getList', () => {
    it('requests the header and filtered first page in one call', async () => {
      const body = { list: { id: 'list-1' }, results: [], list_items: {}, page_info: {} }
      mockGet.mockResolvedValue(body)

      expect(await getList('list-1', 20, 'video', true)).toEqual(body)

      expect(mockGet).toHaveBeenCalledExactlyOnceWith('/api/v1/lists/list-1/items', {
        searchParams: { media_type: 'video', read: false, limit: 20 },
      })
    })

    it('returns null for 404', async () => {
      mockGet.mockRejectedValue(new ApiError('Not Found', 404))

      const result = await getList('missing-id', 20)

      expect(result).toBeNull()
    })
  })

  describe('getMyLists', () => {
    it('fetches the correct endpoint', async () => {
      mockGet.mockResolvedValue({ results: [], lists: {}, page_info: {} })

      await getMyLists()

      expect(mockGet).toHaveBeenCalledWith('/api/v1/lists', {})
    })

    it('forwards search params', async () => {
      mockGet.mockResolvedValue({ results: [], lists: {}, page_info: {} })

      await getMyLists({ searchParams: { limit: 5 } })

      expect(mockGet).toHaveBeenCalledWith('/api/v1/lists', { searchParams: { limit: 5 } })
    })
  })

  describe('getFollowedLists', () => {
    it('fetches the correct endpoint', async () => {
      mockGet.mockResolvedValue({ results: [], lists: {}, page_info: {} })

      await getFollowedLists()

      expect(mockGet).toHaveBeenCalledWith('/api/v1/lists/following', {})
    })

    it('forwards search params', async () => {
      mockGet.mockResolvedValue({ results: [], lists: {}, page_info: {} })

      await getFollowedLists({ searchParams: { limit: 5 } })

      expect(mockGet).toHaveBeenCalledWith('/api/v1/lists/following', {
        searchParams: { limit: 5 },
      })
    })
  })
})
