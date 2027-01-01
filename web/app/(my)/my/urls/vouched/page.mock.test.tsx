import '@/test-helpers/i18n/mock-json-messages'
import { render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { mockGet, mockRequireCurrentUser } = vi.hoisted(() => ({
  mockGet: vi.fn<VitestLooseMock>(),
  mockRequireCurrentUser: vi.fn<VitestLooseMock>(),
}))

vi.mock(import('@/lib/auth/require-current-user'), () => ({
  requireCurrentUser: mockRequireCurrentUser,
}))
vi.mock(
  import('@/lib/api/server/instance'),
  () => ({ serverApi: { get: mockGet } }) as unknown as typeof import('@/lib/api/server/instance'),
)
vi.mock(import('@/components/web-search/vouched-links'), () => ({
  VouchedLinks: ({ query, sort }: { query: string; sort: string }) => (
    <p>{`query=${query} sort=${sort}`}</p>
  ),
}))

import MyVouchedLinksPage from './page'

describe('MyVouchedLinksPage', () => {
  beforeEach(() => {
    mockGet.mockReset()
    mockRequireCurrentUser.mockReset()
  })

  it('reads no links when signed out', async () => {
    mockRequireCurrentUser.mockRejectedValue(new Error('redirect:/login'))
    await expect(MyVouchedLinksPage({ searchParams: Promise.resolve({}) })).rejects.toThrow(
      'redirect:/login',
    )
    expect(mockGet).not.toHaveBeenCalled()
  })

  it.each([
    [
      { query: ' tea ', sort: 'oldest' },
      { query: 'tea', sort: 'oldest' },
    ],
    [
      { query: ['tea', 'milk'], sort: 'popular' },
      { query: '', sort: 'newest' },
    ],
  ])('reads and shows the links for %o', async (params, expected) => {
    mockRequireCurrentUser.mockResolvedValue({ id: 'user-1' })
    render(await MyVouchedLinksPage({ searchParams: Promise.resolve(params) }))
    expect(mockGet).toHaveBeenCalledWith('/api/v1/my/url-vouches', { searchParams: expected })
    expect(screen.getByText(`query=${expected.query} sort=${expected.sort}`)).toBeVisible()
  })
})
