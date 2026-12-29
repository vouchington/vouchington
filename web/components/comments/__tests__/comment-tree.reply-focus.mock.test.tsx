import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  makeComment,
  makeData,
  renderWithAuth,
} from '@/test-helpers/components/comment-tree-fixtures'
import { CommentTree } from '../comment-tree'
import { previewMarkdown } from '@/lib/api/client/markdown'
import { createPost } from '@/lib/api/client/post-mutations'
import type { User } from '@/types/user'

vi.mock(import('@/lib/api/client/bookmarks'), () => ({
  bookmarkEntity: vi.fn<VitestLooseMock>().mockResolvedValue({}),
  unbookmarkEntity: vi.fn<VitestLooseMock>().mockResolvedValue(undefined),
}))

function openReply() {
  renderWithAuth(
    <CommentTree
      data={makeData([makeComment('1', 'root-1', 'alice'), makeComment('2', 'root-1', 'bob')])}
      rootPostId='root-1'
      rootPostType='discussion'
      rootLockedAt={null}
      isAdmin={false}
      hideDownCount={false}
    />,
    { id: 'user-1' } as User,
  )
  const opener = screen.getAllByTestId('comment-reply-button')[0]!
  opener.focus()
  fireEvent.click(opener)
  return { opener, form: within(screen.getByTestId('comment-reply-textarea').closest('form')!) }
}

describe('CommentTree reply focus', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    localStorage.clear()
  })

  it('inserts a quote into a reply from Preview without replacing the anonymous draft', () => {
    const { form } = openReply()
    const draft = form.getByTestId('comment-reply-textarea')
    fireEvent.change(draft, { target: { value: 'Keep this' } })
    fireEvent.click(form.getByRole('checkbox'))
    fireEvent.click(form.getByTestId('comment-reply-form-edit'))
    fireEvent.click(screen.getAllByTestId('comment-node-actions-quote')[0]!)
    const editor = form.getByTestId('comment-reply-textarea')
    expect(editor).toHaveFocus()
    expect((editor as HTMLTextAreaElement).value).toMatch(/^> [\s\S]*Keep this$/)
    expect(form.getByRole('checkbox')).toBeChecked()
  })

  it.each([false, true])(
    'keeps one quotation and focuses the draft on repeat Quote (preview %s)',
    preview => {
      const { form } = openReply()
      const quote = screen.getAllByTestId('comment-node-actions-quote')[0]!
      fireEvent.click(quote)
      const editor = form.getByTestId('comment-reply-textarea') as HTMLTextAreaElement
      expect(editor.value).toContain('[→ view comment]')
      const draft = `${editor.value}Keep this`
      fireEvent.change(editor, { target: { value: draft } })
      if (preview) fireEvent.click(form.getByRole('button', { name: 'Preview' }))
      quote.focus()
      fireEvent.click(quote)
      const focused = form.getByTestId('comment-reply-textarea')
      expect(focused).toHaveValue(draft)
      expect(focused).toHaveFocus()
    },
  )

  it('focuses only on Quote and leaves focus on the toggle after re-expansion', () => {
    const { opener } = openReply()
    fireEvent.click(opener)
    const quote = screen.getAllByTestId('comment-node-actions-quote')[0]!
    quote.focus()
    fireEvent.click(quote)
    const editor = screen.getByTestId('comment-reply-textarea')
    expect(editor).toHaveFocus()
    const text = (editor as HTMLTextAreaElement).value
    const toggle = screen.getAllByTestId('comment-node-header-toggle-thread')[0]!
    toggle.focus()
    fireEvent.click(toggle)
    expect(screen.queryByTestId('comment-reply-textarea')).toBeNull()
    fireEvent.click(toggle)
    expect(screen.getByTestId('comment-reply-textarea')).toHaveValue(text)
    expect(toggle).toHaveFocus()
  })

  it('returns to the Reply button after Cancel', () => {
    const { opener, form } = openReply()
    const cancel = form.getByTestId('comment-reply-cancel')
    cancel.focus()
    fireEvent.click(cancel)
    expect(screen.queryByTestId('comment-reply-textarea')).toBeNull()
    expect(opener).toHaveFocus()
  })

  it('returns to the Reply button after the reply is posted', async () => {
    vi.mocked(createPost).mockResolvedValueOnce({ post: makeComment('3', '1', 'carol') })
    vi.mocked(previewMarkdown).mockResolvedValueOnce({ html: '<p>Reply</p>' })
    const { opener, form } = openReply()
    fireEvent.change(form.getByTestId('comment-reply-textarea'), { target: { value: 'Reply' } })
    const submit = form.getByTestId('comment-reply-submit')
    submit.focus()
    await act(async () => {
      fireEvent.click(submit)
    })
    await waitFor(() => {
      expect(screen.queryByTestId('comment-reply-textarea')).toBeNull()
    })
    expect(opener).toHaveFocus()
  })

  async function submitPendingReply() {
    const preview = Promise.withResolvers<Awaited<ReturnType<typeof previewMarkdown>>>()
    vi.mocked(createPost).mockResolvedValueOnce({ post: makeComment('3', '2', 'carol') })
    vi.mocked(previewMarkdown).mockReturnValueOnce(preview.promise)
    const { opener, form } = openReply()
    fireEvent.change(form.getByTestId('comment-reply-textarea'), { target: { value: 'First' } })
    await act(async () => {
      fireEvent.click(form.getByTestId('comment-reply-submit'))
    })
    return { opener, preview }
  }

  it('keeps Quote focusable but unavailable only on the comment being replied to', async () => {
    const { preview } = await submitPendingReply()
    const [quote, other] = screen.getAllByRole('button', { name: 'Quote' })
    expect(quote).toHaveAttribute('aria-disabled', 'true')
    expect(other).not.toHaveAttribute('aria-disabled', 'true')
    quote!.focus()
    fireEvent.click(quote!)
    expect(quote).toHaveFocus()
    expect(screen.getByTestId('comment-reply-textarea')).toHaveValue('First')
    await act(async () => preview.resolve({ html: 'First' }))
    expect(quote).not.toHaveAttribute('aria-disabled', 'true')
  })

  it('closes the submitted reply even if the thread is collapsed when it finishes', async () => {
    const { preview } = await submitPendingReply()
    const toggle = screen.getAllByTestId('comment-node-header-toggle-thread')[0]!
    fireEvent.click(toggle)
    expect(screen.queryByTestId('comment-reply-textarea')).toBeNull()
    await act(async () => preview.resolve({ html: 'First' }))
    await act(async () => {
      fireEvent.click(toggle)
    })
    expect(screen.getByText('First')).toBeVisible()
    expect(screen.queryByTestId('comment-reply-textarea')).toBeNull()
  })

  it('preserves a draft reopened on the same comment while its earlier reply finishes', async () => {
    const { opener, preview } = await submitPendingReply()
    fireEvent.click(opener)
    fireEvent.click(opener)
    const draft = screen.getByTestId('comment-reply-textarea')
    draft.focus()
    fireEvent.change(draft, { target: { value: 'Second' } })
    await act(async () => preview.resolve({ html: 'First' }))
    expect(screen.getByText('First')).toBeVisible()
    expect(screen.getByTestId('comment-reply-textarea')).toHaveValue('Second')
    expect(draft).toHaveFocus()
  })

  it.each(['comment-reply-button', 'comment-node-actions-quote'])(
    'does not go back to the first comment when %s opens a reply on another',
    name => {
      const { opener } = openReply()
      // Safari does not focus a button on click, so the focus is on the page.
      opener.blur()
      fireEvent.click(screen.getAllByTestId(name)[1]!)
      expect(screen.getAllByTestId('comment-reply-textarea')).toHaveLength(1)
      expect(opener).not.toHaveFocus()
    },
  )
})
