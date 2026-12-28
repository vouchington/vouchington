import {
  VALID_REVIEW_CONTENT,
  mockCreateEntityRelation,
  mockCreatePost,
  mockDiscussion,
  mockPreviewMarkdown,
  mockRouterBack,
  mockRouterPush,
  mockToastError,
  mockUpdateMyFinancialProfile,
  mockUpdatePost,
} from '@/test-helpers/components/posts/post-form.mock-support'

import { describe, it, expect, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { PostForm } from '../../post-form'

describe('PostForm submission', () => {
  beforeEach(() => {
    mockRouterPush.mockClear()
    mockRouterBack.mockClear()
    mockCreatePost.mockClear()
    mockUpdatePost.mockClear()
    mockToastError.mockClear()
    mockPreviewMarkdown.mockClear()
    mockUpdateMyFinancialProfile.mockClear()
    mockCreateEntityRelation.mockClear()
  })

  it('shows error when markdown is empty on submit', async () => {
    render(<PostForm postType='discussion' />)
    fireEvent.click(screen.getByText('Post'))
    await waitFor(() => {
      expect(mockToastError).toHaveBeenCalledWith('Content is required.')
    })
    expect(mockCreatePost).not.toHaveBeenCalled()
  })

  it('shows error when review missing rating', async () => {
    render(<PostForm postType='review' />)
    const textarea = screen.getByPlaceholderText('Write your post...')
    fireEvent.change(textarea, { target: { value: VALID_REVIEW_CONTENT } })
    // Select topic first
    fireEvent.click(screen.getByTestId('topic-autocomplete'))
    fireEvent.click(screen.getByText('Post'))
    await waitFor(() => {
      expect(mockToastError).toHaveBeenCalledWith(
        'A star rating is required for each review topic.',
      )
    })
  })

  it('shows error when review missing topic in create mode', async () => {
    render(<PostForm postType='review' />)
    const textarea = screen.getByPlaceholderText('Write your post...')
    fireEvent.change(textarea, { target: { value: VALID_REVIEW_CONTENT } })
    fireEvent.click(screen.getByRole('radio', { name: '3 stars' }))
    fireEvent.click(screen.getByText('Post'))
    await waitFor(() => {
      expect(mockToastError).toHaveBeenCalledWith('A topic is required for each review entry.')
    })
  })

  it('calls createPost with correct data for discussion', async () => {
    mockCreatePost.mockResolvedValue({ post: { ...mockDiscussion, id: 'new-1' } })
    render(<PostForm postType='discussion' />)
    fireEvent.change(screen.getByPlaceholderText('Give your post a title...'), {
      target: { value: 'My Title' },
    })
    fireEvent.change(screen.getByPlaceholderText('Write your post...'), {
      target: { value: 'My content' },
    })
    fireEvent.click(screen.getByText('Post'))
    await waitFor(() => {
      expect(mockCreatePost).toHaveBeenCalledWith({
        post_type: 'discussion',
        title: 'My Title',
        markdown: 'My content',
        broadcast: 'everyone',
        categories: [],
        privacy: 'public',
        is_anonymous: false,
        declared_language: null,
        hp_website: '',
        hp_phone: '',
        cf_turnstile_response: 'test-turnstile-token',
        recaptcha_token: 'test-recaptcha-token',
      })
    })
    expect(mockRouterPush).toHaveBeenCalledWith('/discussion/new-1')
  })

  it('locks the draft until a failed submission releases it', async () => {
    const pending = Promise.withResolvers<never>()
    mockCreatePost.mockReturnValueOnce(pending.promise)
    render(<PostForm postType='discussion' />)
    const body = screen.getByPlaceholderText('Write your post...')
    fireEvent.change(body, { target: { value: 'Keep this draft' } })
    fireEvent.click(screen.getByText('Post'))
    await waitFor(() => expect(mockCreatePost).toHaveBeenCalled())
    expect(body).toBeDisabled()
    expect(screen.getByPlaceholderText('Give your post a title...')).toBeDisabled()
    expect(screen.getByText('Cancel')).toBeDisabled()
    pending.reject(new Error('offline'))
    await waitFor(() => expect(body).toBeEnabled())
    expect(body).toHaveValue('Keep this draft')
  })

  it('keeps the submit button disabled after success while routing', async () => {
    mockCreatePost.mockResolvedValue({ post: mockDiscussion })
    render(<PostForm postType='discussion' />)

    fireEvent.change(screen.getByPlaceholderText('Write your post...'), {
      target: { value: 'Fresh discussion content' },
    })
    fireEvent.click(screen.getByText('Post'))

    await waitFor(() => {
      expect(mockCreatePost).toHaveBeenCalled()
      expect(mockRouterPush).toHaveBeenCalledWith('/discussion/post-1')
    })

    expect(screen.getByRole('button', { name: 'Saving...' })).toBeDisabled()
  })

  it('calls updatePost in edit mode', async () => {
    mockUpdatePost.mockResolvedValue({ post: { ...mockDiscussion } })
    render(
      <PostForm
        postType='discussion'
        post={mockDiscussion}
        initialDiscussionCategories={[
          { id: 'topic-1', name: 'Travel' },
          { id: '', name: '', hashtag: '#Travel.Deals' },
        ]}
      />,
    )
    fireEvent.change(screen.getByPlaceholderText('Write your post...'), {
      target: { value: 'Updated content' },
    })
    fireEvent.click(screen.getByText('Save Changes'))
    await waitFor(() => {
      expect(mockUpdatePost).toHaveBeenCalledWith('post-1', {
        title: 'Existing Title',
        markdown: 'Updated content',
      })
    })
  })

  it('calls router.back() on cancel', () => {
    render(<PostForm postType='discussion' />)
    fireEvent.click(screen.getByText('Cancel'))
    expect(mockRouterBack).toHaveBeenCalled()
  })

  it('calls previewMarkdown when switching to Preview tab with content', async () => {
    mockPreviewMarkdown.mockResolvedValue({ html: '<p>preview html</p>' })
    render(<PostForm postType='discussion' />)

    fireEvent.change(screen.getByPlaceholderText('Write your post...'), {
      target: { value: 'Hello **world**' },
    })
    // Radix Tabs triggers onValueChange via onFocus (automatic activation mode).
    fireEvent.focus(screen.getByRole('tab', { name: 'Preview' }))

    // waitFor polls until the 200ms debounce fires and the mock is called
    await waitFor(
      () => {
        expect(mockPreviewMarkdown).toHaveBeenCalledWith('Hello **world**')
      },
      { timeout: 500 },
    )
  })

  it('keeps the declared language on an existing post preview', async () => {
    mockPreviewMarkdown.mockResolvedValue({ html: '<p>مرحبا</p>' })
    render(
      <PostForm
        postType='discussion'
        post={{ ...mockDiscussion, declared_language: 'ar' }}
      />,
    )

    fireEvent.focus(screen.getByRole('tab', { name: 'Preview' }))

    const preview = await screen.findByText('مرحبا')
    expect(preview.parentElement).toHaveAttribute('lang', 'ar')
    expect(preview.parentElement).toHaveAttribute('dir', 'rtl')
  })

  it('shows muted placeholder when switching to Preview tab with empty content', async () => {
    render(<PostForm postType='discussion' />)
    // Radix Tabs triggers onValueChange via onFocus (automatic activation mode).
    fireEvent.focus(screen.getByRole('tab', { name: 'Preview' }))

    // Empty markdown skips the API call — placeholder renders once the tab is active
    await waitFor(() => {
      expect(screen.getByText('Nothing to preview yet.')).toBeInTheDocument()
    })
    expect(mockPreviewMarkdown).not.toHaveBeenCalled()
  })
})
