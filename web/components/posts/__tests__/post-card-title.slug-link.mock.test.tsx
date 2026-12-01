import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { PostCardTitle } from '../post-card/post-card-title'
import type { Post } from '@/types/posts'

vi.mock(
  import('next/dynamic'),
  () =>
    ({
      default: (loader: () => Promise<unknown>) =>
        loader.toString().includes('follower-share-actions')
          ? () => <div data-testid='follower-share-actions' />
          : () => null,
    }) as unknown as typeof import('next/dynamic'),
)

vi.mock(import('@/components/shared/follower-share-actions'), () => ({
  FollowerShareActions: () => <div data-testid='follower-share-actions' />,
}))

const post = {
  id: '0195a000-0000-7000-8000-000000000001',
  post_type: 'discussion',
  title: 'Hello world',
  markdown: '',
} as Post

function renderTitle(overrides: Partial<Post>) {
  render(
    <PostCardTitle
      post={{ ...post, ...overrides }}
      routePath='discussion'
      view='card'
      shareable={false}
    />,
  )
}

describe('PostCardTitle link', () => {
  it('links to the post slug when it has one', () => {
    renderTitle({ slug: 'hello-world-abc123' })

    expect(screen.getByRole('link', { name: 'Hello world' })).toHaveAttribute(
      'href',
      '/discussion/hello-world-abc123',
    )
  })

  it('falls back to the id when the post has no slug', () => {
    renderTitle({ slug: null })

    expect(screen.getByRole('link', { name: 'Hello world' })).toHaveAttribute(
      'href',
      `/discussion/${post.id}`,
    )
  })
})
