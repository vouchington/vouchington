import { createNavMock, navMockModule } from '@/test-helpers/next-navigation-mock'
import { askedBeforeLeaving, renderWithSiteLink } from '@/test-helpers/unsaved-changes'
import { AuthProvider } from '@/lib/auth/auth-provider'
import type { Post } from '@/types/posts'
import { fireEvent, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { CommentNodeEditForm } from '../comment-node-edit-form'
import { CommentReplyForm } from '../comment-reply-form'

vi.mock(import('next/navigation'), () => navMockModule)
vi.mock(
  import('@/components/shared/markdown-content'),
  () =>
    ({
      MARKDOWN_CONTENT_FEATURES_RICH: { code: true, images: true, utm: true },
      MarkdownContent: ({ html }: { html: string }) => <div>{html}</div>,
    }) as unknown as typeof import('@/components/shared/markdown-content'),
)
const nav = createNavMock()

function type(value: string) {
  fireEvent.change(screen.getByRole('textbox'), { target: { value } })
}

describe('Leaving a page with comment text', () => {
  beforeEach(() => nav.reset())

  it('asks for a typed reply, and not for an untouched quote or a cleared one', () => {
    renderWithSiteLink(
      <AuthProvider initialUser={{ id: 'user-1' } as never}>
        <CommentReplyForm
          parentId='post-1'
          rootId='post-1'
          onSuccess={vi.fn<(comment: Post, html?: string) => void>()}
          initialMarkdown='> A quote'
        />
      </AuthProvider>,
    )
    expect(askedBeforeLeaving()).toBe(false)
    type('> A quote\n\nMy answer')
    expect(askedBeforeLeaving()).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: 'Keep editing' }))
    expect(screen.getByRole('textbox')).toHaveValue('> A quote\n\nMy answer')
    type('> A quote')
    expect(askedBeforeLeaving()).toBe(false)
  })

  it('asks for a changed comment, and not for an unchanged one', () => {
    renderWithSiteLink(
      <CommentNodeEditForm
        post={{ id: 'comment-1', markdown: 'Saved text' } as Post}
        onSave={vi.fn<(post: Post) => void>()}
        onCancel={vi.fn<() => void>()}
      />,
    )
    expect(askedBeforeLeaving()).toBe(false)
    type('Changed text')
    expect(askedBeforeLeaving()).toBe(true)
  })
})
