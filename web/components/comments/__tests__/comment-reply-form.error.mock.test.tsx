import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { ApiError } from '@vouchington/api-client'
import { navMockModule } from '@/test-helpers/next-navigation-mock'

vi.mock(import('next/navigation'), () => navMockModule)

vi.mock(import('@/lib/api/client/post-mutations'), () => ({
  createPost: vi.fn<VitestLooseMock>(),
}))

vi.mock(import('@/lib/api/client/markdown'), () => ({
  previewMarkdown: vi.fn<VitestLooseMock>().mockResolvedValue({ html: '' }),
}))

vi.mock(
  import('@/lib/auth/context'),
  () =>
    ({
      useAuth: () => ({
        currentUser: { id: 'u1' },
        isAuthenticated: true,
        logout: vi.fn<() => Promise<void>>(),
        setUser: vi.fn<(user: { id: string } | null) => void>(),
      }),
    }) as unknown as typeof import('@/lib/auth/context'),
)

vi.mock(
  import('@/components/shared/markdown-content'),
  () =>
    ({
      MARKDOWN_CONTENT_FEATURES_RICH: { code: true, images: true, utm: true },
      MarkdownContent: ({ html }: { html: string }) => <div data-testid='markdown'>{html}</div>,
    }) as unknown as typeof import('@/components/shared/markdown-content'),
)

const { toastMock } = vi.hoisted(() => {
  const mock = Object.assign(vi.fn<VitestLooseMock>(), {
    error: vi.fn<VitestLooseMock>(),
    success: vi.fn<VitestLooseMock>(),
  })
  return { toastMock: mock }
})

vi.mock(
  import('sonner'),
  () =>
    ({
      toast: toastMock,
    }) as unknown as typeof import('sonner'),
)

vi.mock(import('@/lib/on-error'), () => ({
  default: (
    err: unknown,
    options: { fallback: string; displayMessageByCode?: Readonly<Record<string, string>> },
  ) => {
    const code = err instanceof ApiError ? err.code : undefined
    const msg = (code ? options.displayMessageByCode?.[code] : undefined) ?? options.fallback
    toastMock.error(msg)
    return msg
  },
  onSuccess: (message: string) => {
    toastMock.success(message)
  },
}))

import { CommentReplyForm } from '../comment-reply-form'
import { createPost } from '@/lib/api/client/post-mutations'

const mockCreatePost = vi.mocked(createPost)

const baseProps = {
  parentId: 'parent-1',
  rootId: 'root-1',
  onSuccess: vi.fn<VitestLooseMock>(),
}

describe('CommentReplyForm — error path', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('keeps a draft available to copy when the parent is removed', () => {
    const { rerender } = render(<CommentReplyForm {...baseProps} />)
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Keep me' } })
    rerender(
      <CommentReplyForm
        {...baseProps}
        parentUnavailable
      />,
    )
    const draft = screen.getByRole('textbox')
    expect(draft).toHaveValue('Keep me')
    expect(draft).toHaveAttribute('readonly')
    expect(screen.getByRole('button', { name: 'Reply' })).toBeDisabled()
    fireEvent.submit(draft.closest('form')!)
    expect(mockCreatePost).not.toHaveBeenCalled()
  })

  it('locks anonymous and cancel while posting and returns from preview on success', async () => {
    const pending = Promise.withResolvers<Awaited<ReturnType<typeof createPost>>>()
    mockCreatePost.mockReturnValueOnce(pending.promise)
    render(
      <CommentReplyForm
        {...baseProps}
        showCancel
        onCancel={vi.fn<() => void>()}
      />,
    )
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Post this' } })
    fireEvent.click(screen.getByRole('button', { name: 'Preview' }))
    fireEvent.click(screen.getByRole('button', { name: 'Reply' }))
    await waitFor(() => expect(mockCreatePost).toHaveBeenCalled())
    expect(screen.getByRole('checkbox')).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled()
    pending.resolve({ post: { id: 'new' } } as Awaited<ReturnType<typeof createPost>>)
    expect(await screen.findByRole('textbox')).toHaveValue('')
  })

  it('keeps the draft when the author has blocked replies', async () => {
    mockCreatePost.mockRejectedValueOnce(
      new ApiError('Forbidden', 403, { code: 'USER_REPLY_BLOCKED' }),
    )
    render(<CommentReplyForm {...baseProps} />)
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'My draft' } })
    fireEvent.click(screen.getByRole('button', { name: 'Reply' }))
    await waitFor(() =>
      expect(toastMock.error).toHaveBeenCalledWith('You cannot reply to this person.'),
    )
    expect(screen.getByRole('textbox')).toHaveValue('My draft')
  })

  it('reports submit failures via onError fallback', async () => {
    mockCreatePost.mockRejectedValueOnce(new Error('Network down'))

    render(<CommentReplyForm {...baseProps} />)
    const textarea = screen.getByRole('textbox') as HTMLTextAreaElement
    fireEvent.change(textarea, { target: { value: 'reply body' } })

    fireEvent.click(screen.getByRole('button', { name: 'Reply' }))

    await waitFor(() => {
      expect(toastMock.error).toHaveBeenCalledWith('Failed to post comment')
    })
  })

  it('shows inline retry time and /plans link on 429 CONTRIBUTION_QUOTA_EXCEEDED', async () => {
    mockCreatePost.mockRejectedValueOnce(
      new ApiError('Contribution limit exceeded. Please try again later.', 429, {
        code: 'CONTRIBUTION_QUOTA_EXCEEDED',
        retry_after_seconds: 540,
        can_upgrade: true,
      }),
    )

    render(<CommentReplyForm {...baseProps} />)
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'reply body' } })
    fireEvent.click(screen.getByRole('button', { name: 'Reply' }))

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent(
      'You have reached the commenting limit. You can try again in 9 minutes.',
    )
    expect(screen.getByRole('link', { name: 'View plans' })).toHaveAttribute('href', '/plans')
    expect(toastMock.error).toHaveBeenCalledWith(
      'You have reached the commenting limit. You can try again in 9 minutes.',
    )
  })
})
