import '@/test-helpers/i18n/mock-json-messages'
import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'

vi.mock(import('@/components/users/user-posts-page'), () => ({
  renderUserPostsPage: vi.fn<VitestLooseMock>(({ idOrUsername }: { idOrUsername: string }) => (
    <div data-testid='user-posts-page'>{idOrUsername}</div>
  )),
}))
vi.mock(import('@/lib/seo/metadata'), () => ({
  createNoIndexMetadata: vi.fn<VitestLooseMock>(() => ({})),
}))

import { renderUserPostsPage } from '@/components/users/user-posts-page'
import Comments from '../comments/page'
import Discussions from '../discussions/page'
import Reviews from '../reviews/page'
import UserPostsAllRoute, { dynamic } from './page'

describe('UserPostsAllRoute', () => {
  it('exports force-dynamic', () => {
    expect(dynamic).toBe('force-dynamic')
  })

  it.each([
    ['comment', Comments],
    ['discussion', Discussions],
    ['review', Reviews],
  ] as const)('starts the %s list with the selected time range', async (postTypes, route) => {
    vi.mocked(renderUserPostsPage).mockClear()
    await route({
      params: Promise.resolve({ idOrUsername: 'alice' }),
      searchParams: Promise.resolve({ time_range: '1m' }),
    })
    expect(renderUserPostsPage).toHaveBeenCalledExactlyOnceWith({
      idOrUsername: 'alice',
      timeRange: '1m',
      postTypes,
    })
  })

  it('passes the route identifier to the posts renderer', async () => {
    const result = await UserPostsAllRoute({
      params: Promise.resolve({ idOrUsername: 'alice' }),
      searchParams: Promise.resolve({}),
    })
    render(result)
    expect(screen.getByTestId('user-posts-page')).toHaveTextContent('alice')
  })
})
