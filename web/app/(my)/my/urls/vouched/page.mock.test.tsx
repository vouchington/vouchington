import '@/test-helpers/i18n/mock-json-messages'
import { render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { mockGetVouchedLinks, mockRequireCurrentUser } = vi.hoisted(() => ({
  mockGetVouchedLinks: vi.fn<VitestLooseMock>(),
  mockRequireCurrentUser: vi.fn<VitestLooseMock>(),
}))

vi.mock(import('@/lib/auth/require-current-user'), () => ({
  requireCurrentUser: mockRequireCurrentUser,
}))
vi.mock(
  import('@/lib/api/server/web-search'),
  () =>
    ({
      getVouchedLinks: mockGetVouchedLinks,
    }) as unknown as typeof import('@/lib/api/server/web-search'),
)
vi.mock(import('@/components/web-search/vouched-links'), () => ({
  VouchedLinks: ({ query, sort }: { query: string; sort: string }) => (
    <p>{`query=${query} sort=${sort}`}</p>
  ),
}))

import MyVouchedLinksPage from './page'

describe('MyVouchedLinksPage', () => {
  beforeEach(() => {
    mockGetVouchedLinks.mockReset()
    mockRequireCurrentUser.mockReset()
  })

  it('reads no links when signed out', async () => {
    mockRequireCurrentUser.mockRejectedValue(new Error('redirect:/login'))
    await expect(MyVouchedLinksPage({ searchParams: Promise.resolve({}) })).rejects.toThrow(
      'redirect:/login',
    )
    expect(mockGetVouchedLinks).not.toHaveBeenCalled()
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
    expect(mockGetVouchedLinks).toHaveBeenCalledWith(expected.query, expected.sort)
    expect(screen.getByText(`query=${expected.query} sort=${expected.sort}`)).toBeVisible()
  })
})
