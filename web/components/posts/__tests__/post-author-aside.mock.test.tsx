import { beforeAll, describe, expect, it, vi } from 'vitest'
import type { ReactNode } from 'react'
import { render, screen, waitFor } from '@testing-library/react'
import { createTranslator } from '@ts-shared/ui-messages'
import { enMessages } from '@ts-shared/test-helpers/locale-catalogs.mts'
import { createNextDynamicMock } from '@/test-helpers/components/topics/next-link-dynamic-mocks'
import { PostAuthorAside } from '../post-author-aside'
import type { AuthorAside } from '@/types/posts'
import type { ProfileLink } from '@/types/user'
import '@/test-helpers/components/shared/markdown-highlighter.mock-support'

vi.mock(import('next/dynamic'), () => createNextDynamicMock())

vi.mock(
  import('next/link'),
  () =>
    ({
      default: ({
        children,
        href,
        ...props
      }: {
        children: ReactNode
        href: string
        [k: string]: unknown
      }) => (
        <a
          href={href}
          {...props}
        >
          {children}
        </a>
      ),
    }) as unknown as typeof import('next/link'),
)

vi.mock(
  import('@/components/shared/follow-button'),
  () =>
    ({
      FollowButton: ({
        entityId,
        currentUserId,
      }: {
        entityId: string
        currentUserId: string | null
      }) => (
        <button
          type='button'
          data-entity={entityId}
          data-user={currentUserId ?? ''}
        >
          Follow
        </button>
      ),
    }) as unknown as typeof import('@/components/shared/follow-button'),
)

const author = {
  account_type: null,
  __entity_type: 'user' as const,
  id: 'author-1',
  username: 'story-teller',
  profile_image_id: null,
}

const makeAside = (overrides: Partial<AuthorAside> = {}): AuthorAside => ({
  about_html: '',
  lingua_rs_detected_language: null,
  profile_links: [],
  is_following: false,
  ...overrides,
})

describe('PostAuthorAside', () => {
  let t: ReturnType<typeof createTranslator>

  beforeAll(() => {
    t = createTranslator('en', enMessages)
  })

  it('renders linked username', () => {
    render(
      <PostAuthorAside
        t={t}
        author={author}
        aside={makeAside()}
        postType='discussion'
      />,
    )
    const link = screen.getByRole('link', { name: /story-teller/i })
    expect(link).toBeInTheDocument()
    expect((link as HTMLAnchorElement).href).toContain('/user/story-teller')
  })

  it('renders bio and Read more when about_html non-empty', async () => {
    render(
      <PostAuthorAside
        t={t}
        author={author}
        aside={makeAside({ about_html: '<p>Hello world</p>' })}
        postType='discussion'
      />,
    )
    expect(screen.getByText('Hello world')).toBeInTheDocument()
    expect(screen.getByText('Read more →')).toBeInTheDocument()
  })

  it('marks the bio with the author detected language', () => {
    const { container } = render(
      <PostAuthorAside
        t={t}
        author={author}
        aside={makeAside({
          about_html: '<p>نبذة</p>',
          lingua_rs_detected_language: 'ar',
        })}
        postType='discussion'
      />,
    )

    const bio = container.querySelector('[lang]')
    expect(bio).toHaveAttribute('lang', 'ar')
    expect(bio).toHaveAttribute('dir', 'rtl')
    expect(bio).toHaveTextContent('نبذة')
  })

  it('adds outbound UTM params to external links in the bio', async () => {
    render(
      <PostAuthorAside
        t={t}
        author={author}
        aside={makeAside({ about_html: '<p><a href="https://example.com/me">Profile</a></p>' })}
        postType='discussion'
      />,
    )

    const link = screen.getByRole('link', { name: 'Profile' })
    await waitFor(() => {
      expect(link).toHaveAttribute(
        'href',
        'https://example.com/me?utm_source=voucha.ai&utm_medium=referral',
      )
    })
  })

  it('hides Read more when about_html empty', async () => {
    render(
      <PostAuthorAside
        t={t}
        author={author}
        aside={makeAside()}
        postType='discussion'
      />,
    )
    expect(screen.queryByText('Read more →')).toBeNull()
  })

  it('shows FollowButton for other viewers', async () => {
    render(
      <PostAuthorAside
        t={t}
        author={author}
        aside={makeAside()}
        postType='discussion'
      />,
    )
    expect(await screen.findByRole('button', { name: 'Follow' })).toBeInTheDocument()
  })

  it('hides FollowButton when viewing own post', async () => {
    render(
      <PostAuthorAside
        t={t}
        author={author}
        aside={makeAside()}
        postType='discussion'
      />,
    )
    expect(screen.queryByRole('button', { name: 'Follow' })).toBeNull()
  })

  it('renders social links for non-empty profile_links', async () => {
    const links: ProfileLink[] = [
      {
        id: 'link-1',
        user_id: 'author-1',
        link_type: 'github',
        sort_order: 0,
        url: null,
        handle: 'octocat',
        name: null,
        image_id: null,
        created_at: '2024-01-01T00:00:00Z',
        updated_at: '2024-01-01T00:00:00Z',
      },
    ]
    render(
      <PostAuthorAside
        t={t}
        author={author}
        aside={makeAside({ profile_links: links })}
        postType='discussion'
      />,
    )
    const githubLink = screen.getByRole('link', { name: 'GitHub' })
    expect(githubLink).toBeInTheDocument()
    expect((githubLink as HTMLAnchorElement).href).toContain('github.com/octocat')
  })

  it('hides social section for empty profile_links', async () => {
    render(
      <PostAuthorAside
        t={t}
        author={author}
        aside={makeAside()}
        postType='discussion'
      />,
    )
    expect(screen.queryByRole('link', { name: 'GitHub' })).toBeNull()
  })

  it('renders fallback label and icon avatar when username is null', () => {
    const { container } = render(
      <PostAuthorAside
        t={t}
        author={{ ...author, username: null, display_account: null }}
        aside={makeAside()}
        postType='discussion'
      />,
    )

    const link = screen.getByRole('link', { name: 'Deleted user' })
    expect(link).toHaveAttribute('href', expect.stringContaining('/user/author-1'))
    const avatar = container.querySelector('[data-pw="user-avatar"]')
    expect(avatar).not.toBeNull()
    expect(avatar?.textContent).toBe('')
    expect(avatar?.querySelector('svg[aria-hidden="true"]')).not.toBeNull()
  })

  it('renders display name and its initials when username is null', () => {
    const { container } = render(
      <PostAuthorAside
        t={t}
        author={{ ...author, username: null, display_account: { name: 'Ada Lovelace' } }}
        aside={makeAside()}
        postType='discussion'
      />,
    )

    const link = screen.getByRole('link', { name: /Ada Lovelace/ })
    expect(link).toHaveAttribute('href', expect.stringContaining('/user/author-1'))
    const avatar = container.querySelector('[data-pw="user-avatar"]')
    expect(avatar?.textContent).toBe('AD')
  })
})
