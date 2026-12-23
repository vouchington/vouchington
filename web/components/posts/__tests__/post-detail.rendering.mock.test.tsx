import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  basePost,
  mockPostDetailUser,
  resetPostDetailRenderingMocks,
} from '@/test-helpers/components/posts/post-detail-rendering.mock-support'

vi.mock(import('../post-detail-overflow-menu'), () => ({
  PostDetailOverflowMenu: () => null,
}))

vi.mock(import('../post-proof-controls'), () => ({
  PostProofControls: () => <div>Proof controls</div>,
}))

import { render, screen } from '@testing-library/react'
import { PostDetailWithViewer } from '../post-detail-with-viewer'
import { createTranslator } from '@ts-shared/ui-messages'
import { catalogTreeForLocale } from '@ts-shared/ui-messages/load-catalog-json'
import { PostDetailInEnglish as PostDetail } from '@/test-helpers/components/posts/post-detail-in-english'

import type { Post } from '@/types/posts'

import type { User } from '@/types/user'

describe('PostDetail rendering', () => {
  beforeEach(() => {
    resetPostDetailRenderingMocks()
  })
  it('renders the discussion badge from the request catalog', () => {
    render(
      <PostDetailWithViewer
        post={basePost}
        html=''
        currentUser={null}
        initialSaved={false}
        initialHidden={false}
        hideDownCount
        t={createTranslator('pt', catalogTreeForLocale('pt'))}
      />,
    )
    expect(screen.getByTestId('post-detail-type-badge-discussion')).toHaveTextContent('Discussão')
  })
  it('omits proof controls when embedded in tag management', () => {
    const { rerender } = render(
      <PostDetail
        post={basePost}
        html=''
        isOwner
      />,
    )
    expect(screen.getByText('Proof controls')).toBeInTheDocument()
    rerender(
      <PostDetail
        post={basePost}
        html=''
        isOwner
        hideProofControls
      />,
    )
    expect(screen.queryByText('Proof controls')).not.toBeInTheDocument()
  })
  it('shows the public badge after proof verification', () => {
    render(
      <PostDetail
        post={{ ...basePost, proof_verified: true }}
        html=''
      />,
    )
    expect(screen.getByText('Proof verified')).toBeInTheDocument()
  })
  it('renders a fallback h1 for untitled posts', () => {
    const viewer = {
      currentUser: null,
      initialSaved: false,
      initialHidden: false,
      hideDownCount: true,
      t: createTranslator('es', catalogTreeForLocale('es')),
    }
    const { rerender } = render(
      <PostDetailWithViewer
        {...viewer}
        post={basePost}
        html=''
      />,
    )
    expect(screen.getByRole('heading', { level: 1, name: 'Debate sin título' })).toBeInTheDocument()
    rerender(
      <PostDetailWithViewer
        {...viewer}
        post={{
          ...basePost,
          title: '   ',
          declared_language: 'ar',
          lingua_rs_detected_language: 'en',
        }}
        html=''
      />,
    )
    const heading = screen.getByRole('heading', { level: 1, name: 'Debate sin título' })
    expect(heading).not.toHaveAttribute('lang')
  })
  it('renders anonymous author labels for masked anonymous posts', () => {
    const post: Post = {
      ...basePost,
      title: 'Anonymous post',
      markdown: 'Body',
      broadcast: 'users',
      is_anonymous: true,
    }
    render(
      <PostDetail
        post={post}
        html='<p>Body</p>'
      />,
    )
    expect(screen.getByText('Posted by Anonymous')).toBeInTheDocument()
    expect(screen.getByText('Signed In')).toBeInTheDocument()
  })
  it('renders post type badge in badge strip below title', () => {
    render(
      <PostDetail
        post={{ ...basePost, title: 'Test Post' }}
        html=''
      />,
    )
    const heading = screen.getByRole('heading', { level: 1 })
    const badge = screen.getByText('Discussion', { exact: true })
    expect(badge).toBeInTheDocument()
    expect(heading).toBeInTheDocument()
  })
  it('sets content lang and direction on user-authored titles using declared language before detected language', () => {
    render(
      <PostDetail
        post={{
          ...basePost,
          title: 'مرحبا بالعالم',
          declared_language: 'ar',
          lingua_rs_detected_language: 'en',
        }}
        html='<p>Body</p>'
      />,
    )
    const heading = screen.getByRole('heading', { level: 1, name: 'مرحبا بالعالم' })
    const titleLink = screen.getByRole('link', { name: 'مرحبا بالعالم' })
    expect(heading).toContainElement(titleLink)
    expect(titleLink).toHaveAttribute('lang', 'ar')
    expect(titleLink).toHaveAttribute('dir', 'rtl')
  })
  it('renders a linked community badge in the badge strip', () => {
    render(
      <PostDetail
        post={{ ...basePost, title: 'Community post', community_id: 'community-1' }}
        html=''
        community={{ id: 'community-1', name: 'Rewards Club', slug: 'rewards-club' }}
      />,
    )
    const link = screen.getByText('Rewards Club').closest('a')
    expect(link?.getAttribute('href')).toBe('/communities/rewards-club')
  })
  it('does not render Discuss for locked posts', () => {
    mockPostDetailUser.mockReturnValue({ id: 'user-1' } as User)
    render(
      <PostDetail
        post={{
          ...basePost,
          title: 'Locked discussion',
          locked_at: '2026-06-01T00:00:00Z',
        }}
        html=''
      />,
    )
    expect(screen.queryByRole('button', { name: 'Discuss in community' })).toBeNull()
  })
  it('does not fall back to embedded post community when community is null', () => {
    render(
      <PostDetail
        post={{
          ...basePost,
          title: 'Global post',
          community: { id: 'community-1', name: 'Rewards Club', slug: 'rewards-club' },
        }}
        html=''
        community={null}
      />,
    )
    expect(screen.queryByText('Rewards Club')).toBeNull()
  })
})
