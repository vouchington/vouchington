import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '@vouchington/api-client'
import { getUserShares, getUserVouchedLinks } from './user-shares'

const { mockGet } = vi.hoisted(() => ({ mockGet: vi.fn<VitestLooseMock>() }))

vi.mock(
  import('./instance'),
  () => ({ serverApi: { get: mockGet } }) as unknown as typeof import('./instance'),
)

describe.each([
  [
    'getUserShares',
    (id: string, after?: string) => getUserShares(id, after, 17),
    'shares',
    { limit: 17 },
  ],
  ['getUserVouchedLinks', getUserVouchedLinks, 'vouched-links', {}],
] as const)('%s', (_, read, segment, pagination) => {
  beforeEach(() => {
    mockGet.mockReset()
  })

  it('reads the next page for an encoded profile name', async () => {
    const page = { results: [], page_info: { has_next_page: false, end_cursor: null } }
    mockGet.mockResolvedValue(page)

    await expect(read('maya k', 'cursor')).resolves.toBe(page)
    expect(mockGet).toHaveBeenCalledWith(`/api/v1/users/maya%20k/${segment}`, {
      searchParams: { after: 'cursor', ...pagination },
    })
  })

  it.each([404, 422])('returns null when the profile answers %i', async status => {
    mockGet.mockRejectedValue(new ApiError('No such profile', status))

    await expect(read('nobody')).resolves.toBeNull()
  })

  it('keeps other failures', async () => {
    const error = new ApiError('Unavailable', 503)
    mockGet.mockRejectedValue(error)

    await expect(read('maya')).rejects.toBe(error)
  })
})
