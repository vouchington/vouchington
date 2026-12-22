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

import UserPostsAllRoute, { dynamic } from './page'

describe('UserPostsAllRoute', () => {
  it('exports force-dynamic', () => {
    expect(dynamic).toBe('force-dynamic')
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
