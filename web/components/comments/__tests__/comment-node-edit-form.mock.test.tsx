import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { navMockModule } from '@/test-helpers/next-navigation-mock'
import { updatePost } from '@/lib/api/client/post-mutations'
import { CommentNodeEditForm } from '../comment-node-edit-form'
import { ContentLimitsProvider } from '@/components/content-limits/content-limits-provider'
import type { Post } from '@/types/posts'
import { DEFAULT_READER_LIMITS } from '@ts-shared/utils/reader-limits'

vi.mock(import('@/lib/api/client/post-mutations'), () => ({
  updatePost: vi.fn<VitestLooseMock>(),
}))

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
  default: (_err: unknown, options: { fallback: string }) => {
    toastMock.error(options.fallback)
    return options.fallback
  },
  onSuccess: (message: string) => {
    toastMock.success(message)
  },
}))

vi.mock(import('next/navigation'), () => navMockModule)

const mockedUpdatePost = vi.mocked(updatePost)

const basePost: Post = {
  id: 'comment-1',
  post_type: 'comment',
  title: '',
  markdown: 'Original comment text',
  root_post_id: 'root-1',
  parent_post_id: 'root-1',
  created_by_id: 'user-1',
  created_at: '2024-01-01T00:00:00Z',
  updated_at: '2024-01-01T00:00:00Z',
  deleted_at: null,
  deleted_by_id: null,
  archived_at: null,
  archived_by_id: null,
  broadcast: 'everyone',
  privacy: 'public',
  is_anonymous: false,
  community_id: null,
  clearance_status: 'approved',
}

describe('CommentNodeEditForm', () => {
  it('renders a textarea pre-filled with post.markdown', () => {
    render(
      <CommentNodeEditForm
        post={basePost}
        onSave={vi.fn<VitestLooseMock>()}
        onCancel={vi.fn<VitestLooseMock>()}
      />,
    )
    const textarea = screen.getByRole('textbox') as HTMLTextAreaElement
    expect(textarea.value).toBe('Original comment text')
  })

  it('Save button is disabled when markdown is empty', () => {
    const emptyPost: Post = { ...basePost, markdown: '' }
    render(
      <CommentNodeEditForm
        post={emptyPost}
        onSave={vi.fn<VitestLooseMock>()}
        onCancel={vi.fn<VitestLooseMock>()}
      />,
    )
    const saveButton = screen.getByRole('button', { name: 'Save' })
    expect((saveButton as HTMLButtonElement).disabled).toBe(true)
  })

  it('Save button is disabled when markdown is only whitespace', () => {
    const whitespacePost: Post = { ...basePost, markdown: '   ' }
    render(
      <CommentNodeEditForm
        post={whitespacePost}
        onSave={vi.fn<VitestLooseMock>()}
        onCancel={vi.fn<VitestLooseMock>()}
      />,
    )
    const saveButton = screen.getByRole('button', { name: 'Save' })
    expect((saveButton as HTMLButtonElement).disabled).toBe(true)
  })

  it('Save button is enabled when markdown has content', () => {
    render(
      <CommentNodeEditForm
        post={basePost}
        onSave={vi.fn<VitestLooseMock>()}
        onCancel={vi.fn<VitestLooseMock>()}
      />,
    )
    const saveButton = screen.getByRole('button', { name: 'Save' })
    expect((saveButton as HTMLButtonElement).disabled).toBe(false)
  })

  it('blocks changed text over the configured limit and allows the saved text', () => {
    const saved = 'a'.repeat(12)
    render(
      <ContentLimitsProvider
        limits={{
          post_images_max: 20,
          post_markdown_max_length: 10,
          review_experience_links_max_items: 20,
          copyright_claimant_targets_max: 20,
          follower_distribution_recipients_max: 100,
          reader: DEFAULT_READER_LIMITS,
        }}
      >
        <CommentNodeEditForm
          post={{ ...basePost, markdown: saved }}
          onSave={vi.fn<VitestLooseMock>()}
          onCancel={vi.fn<VitestLooseMock>()}
        />
      </ContentLimitsProvider>,
    )
    const textarea = screen.getByRole('textbox')
    const save = screen.getByRole('button', { name: 'Save' })
    expect(save).toBeEnabled()

    fireEvent.change(textarea, { target: { value: 'b'.repeat(11) } })
    expect(save).toBeDisabled()
    expect(screen.getByRole('alert')).toHaveTextContent('Use 10 characters or fewer.')

    fireEvent.change(textarea, { target: { value: `${'😀'.repeat(10)} ` } })
    expect(save).toBeEnabled()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('Cancel button calls onCancel when clicked', () => {
    const onCancel = vi.fn<VitestLooseMock>()
    render(
      <CommentNodeEditForm
        post={basePost}
        onSave={vi.fn<VitestLooseMock>()}
        onCancel={onCancel}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(onCancel).toHaveBeenCalledTimes(1)
  })

  it('renders with data-pw attribute on the form', () => {
    const { container } = render(
      <CommentNodeEditForm
        post={basePost}
        onSave={vi.fn<VitestLooseMock>()}
        onCancel={vi.fn<VitestLooseMock>()}
      />,
    )
    expect(container.querySelector('[data-pw="comment-edit-form"]')).toBeInTheDocument()
  })

  it('shows success toast and calls onSave when submission succeeds', async () => {
    const updatedPost = { ...basePost, markdown: 'Original comment text' }
    mockedUpdatePost.mockResolvedValueOnce({ post: updatedPost })
    const onSave = vi.fn<VitestLooseMock>()

    render(
      <CommentNodeEditForm
        post={basePost}
        onSave={onSave}
        onCancel={vi.fn<VitestLooseMock>()}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))

    await waitFor(() => {
      expect(toastMock.success).toHaveBeenCalledWith('Comment updated')
      expect(onSave).toHaveBeenCalledWith(updatedPost)
    })
  })

  it('reports submit failures via onError fallback', async () => {
    mockedUpdatePost.mockRejectedValueOnce(new Error('Update failed'))

    render(
      <CommentNodeEditForm
        post={basePost}
        onSave={vi.fn<VitestLooseMock>()}
        onCancel={vi.fn<VitestLooseMock>()}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))

    await waitFor(() => {
      expect(toastMock.error).toHaveBeenCalledWith('Failed to save comment')
    })
  })
})
