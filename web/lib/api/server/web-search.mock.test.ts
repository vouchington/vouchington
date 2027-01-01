import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getVouchedLinks, getWebSearch } from './web-search'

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

describe('getWebSearch', () => {
  beforeEach(() => {
    mockGet.mockReset()
    mockGet.mockResolvedValue({ results: [], page_info: {} })
  })

  it('calls /api/v1/web-search with default empty options', async () => {
    await getWebSearch()
    expect(mockGet).toHaveBeenCalledWith('/api/v1/web-search', {})
  })

  it('passes search params through to the API', async () => {
    await getWebSearch({ searchParams: { query: 'test query' } })
    expect(mockGet).toHaveBeenCalledWith('/api/v1/web-search', {
      searchParams: { query: 'test query' },
    })
  })
})

describe('getVouchedLinks', () => {
  it('asks for the links the viewer vouched for, with their filter and order', async () => {
    const page = { results: [], page_info: {} }
    mockGet.mockReset()
    mockGet.mockResolvedValue(page)
    await expect(getVouchedLinks({ query: 'tea', sort: 'oldest' })).resolves.toBe(page)
    expect(mockGet).toHaveBeenCalledWith('/api/v1/my/url-vouches', {
      searchParams: { query: 'tea', sort: 'oldest' },
    })
  })
})
