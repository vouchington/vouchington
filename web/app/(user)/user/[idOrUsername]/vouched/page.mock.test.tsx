import '@/test-helpers/i18n/mock-json-messages'
import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { getUserVouchedLinks } from '@/lib/api/server/user-shares'
import VouchedPage from './page'

vi.mock(import('@/lib/api/server/user-shares'), () => ({
  getUserVouchedLinks: vi.fn<VitestLooseMock>(),
  getUserShares: vi.fn<VitestLooseMock>(),
}))
vi.mock(import('next/navigation'), async original => ({
  ...(await original()),
  notFound: () => {
    throw new Error('hidden')
  },
}))

const load = () =>
  VouchedPage({
    params: Promise.resolve({ idOrUsername: 'alice' }),
    searchParams: Promise.resolve({}),
  })
const page_info = { has_next_page: false, start_cursor: null, end_cursor: null }

describe('profile vouches', () => {
  it('shows the visible note and site', async () => {
    vi.mocked(getUserVouchedLinks).mockResolvedValueOnce({
      author_id: 'author',
      page_info,
      results: [
        {
          id: 'page',
          url: 'https://example.com/guide',
          hostname: 'example.com',
          title: 'Guide',
          description: 'Wildflowers',
          created_at: '2026-01-01T00:00:00Z',
          note: 'A local guide',
          note_id: 'id',
          vouches: { count: 1, count_capped: false, viewer_vouch_url_id: null },
        },
      ],
    })
    render(await load())
    expect(screen.getByText('A local guide')).toBeVisible()
    expect(screen.getByText('example.com')).toBeVisible()
  })
  it('shows an empty list', async () => {
    vi.mocked(getUserVouchedLinks).mockResolvedValueOnce({
      author_id: 'author',
      page_info,
      results: [],
    })
    render(await load())
    expect(screen.getByText('No items yet')).toBeVisible()
  })
  it('offers the next page even if blocked sites left this one empty', async () => {
    vi.mocked(getUserVouchedLinks).mockResolvedValueOnce({
      author_id: 'author',
      page_info: { ...page_info, has_next_page: true, end_cursor: 'cursor' },
      results: [],
    })
    render(await load())
    expect(screen.getByRole('link')).toHaveAttribute('href', '/user/alice/vouched?after=cursor')
  })
  it('returns not found for a hidden list', async () => {
    vi.mocked(getUserVouchedLinks).mockResolvedValueOnce(null)
    await expect(load()).rejects.toThrow('hidden')
  })
})
