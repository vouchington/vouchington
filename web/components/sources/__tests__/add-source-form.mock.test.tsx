import { describe, expect, it, vi, beforeEach } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { ApiError } from '@vouchington/api-client'
import * as sourceImport from '@/lib/api/client/source-import'

const { mockCreateSource, mockPush, mockTopicHref, mockOnError, mockOnSuccess } = vi.hoisted(
  () => ({
    mockCreateSource: vi.fn<VitestLooseMock>(),
    mockPush: vi.fn<VitestLooseMock>(),
    mockTopicHref: vi.fn<VitestLooseMock>().mockReturnValue('/topics/test-feed'),
    mockOnError: vi.fn<VitestLooseMock>(),
    mockOnSuccess: vi.fn<VitestLooseMock>(),
  }),
)

vi.mock(import('@/lib/api/client'), () => ({
  createSource: mockCreateSource,
}))

vi.mock(
  import('next/navigation'),
  () =>
    ({
      useRouter: () => ({ push: mockPush }),
    }) as unknown as typeof import('next/navigation'),
)

vi.mock(import('@/lib/api/client/source-import'), async importOriginal => ({
  ...(await importOriginal()),
  waitForSourceImport: vi.fn<VitestLooseMock>().mockResolvedValue({
    entityId: 'feed-id',
    topicSlug: 'test-feed',
  }),
}))

vi.mock(import('@/lib/links/entity-href'), () => ({
  topicHref: mockTopicHref,
}))

vi.mock(import('@/lib/on-error'), () => ({
  default: mockOnError,
  onSuccess: mockOnSuccess,
}))

import { AddSourceForm } from '../add-source-form'

describe('AddSourceForm', () => {
  beforeEach(() => {
    mockCreateSource.mockReset()
    mockPush.mockReset()
    mockOnError.mockReset()
    mockOnSuccess.mockReset()
    mockTopicHref.mockReturnValue('/topics/test-feed')
    vi.mocked(sourceImport.waitForSourceImport).mockResolvedValue({
      entityId: 'feed-id',
      topicSlug: 'test-feed',
    })
    mockCreateSource.mockResolvedValue({
      import: {
        id: 'import-id',
        total_rows: 1,
        pending_rows: 1,
        completed_rows: 0,
        failed_rows: 0,
        skipped_rows: 0,
        completed_at: null,
        created_at: '2026-01-01T00:00:00.000Z',
      },
      status_url: '/api/v1/my/import/rss-feeds/import-id',
    })
  })

  it('renders with correct input label for news kind', () => {
    render(<AddSourceForm kind='news' />)
    expect(screen.getByText('Feed URL')).toBeInTheDocument()
  })

  it('renders with correct input label for podcast kind', () => {
    render(<AddSourceForm kind='podcast' />)
    expect(screen.getByText('Podcast RSS URL')).toBeInTheDocument()
  })

  it('renders with correct input label for video kind', () => {
    render(<AddSourceForm kind='video' />)
    expect(screen.getByText('Channel URL')).toBeInTheDocument()
  })

  it('submit button is disabled when url is empty', () => {
    render(<AddSourceForm kind='news' />)
    const btn = screen.getByRole('button', { name: 'Add News Source' }) as HTMLButtonElement
    expect(btn.disabled).toBe(true)
  })

  it('calls createSource with rss_feed_url and follow=true on submit', async () => {
    render(<AddSourceForm kind='podcast' />)
    const input = screen.getByRole('textbox') as HTMLInputElement
    fireEvent.change(input, { target: { value: 'https://example.com/feed.xml' } })
    fireEvent.submit(input.closest('form')!)
    await waitFor(() => {
      expect(mockCreateSource).toHaveBeenCalledWith({
        rss_feed_url: 'https://example.com/feed.xml',
        follow: true,
      })
    })
  })

  it('calls onSuccess on successful submit', async () => {
    const onSuccess = vi.fn<VitestLooseMock>()
    render(
      <AddSourceForm
        kind='podcast'
        onSuccess={onSuccess}
      />,
    )
    const input = screen.getByRole('textbox') as HTMLInputElement
    fireEvent.change(input, { target: { value: 'https://example.com/feed.xml' } })
    fireEvent.submit(input.closest('form')!)
    await waitFor(() => {
      expect(onSuccess).toHaveBeenCalledTimes(1)
    })
  })

  it('shows success toast on successful submit', async () => {
    render(<AddSourceForm kind='news' />)
    const input = screen.getByRole('textbox') as HTMLInputElement
    fireEvent.change(input, { target: { value: 'https://example.com/feed.xml' } })
    fireEvent.submit(input.closest('form')!)
    await waitFor(() => {
      expect(mockOnSuccess).toHaveBeenCalledWith('Source added successfully')
    })
  })

  it('navigates to topic page on success', async () => {
    render(<AddSourceForm kind='news' />)
    const input = screen.getByRole('textbox') as HTMLInputElement
    fireEvent.change(input, { target: { value: 'https://example.com/feed.xml' } })
    fireEvent.submit(input.closest('form')!)
    await waitFor(() => {
      expect(mockPush).toHaveBeenCalledWith('/topics/test-feed')
    })
  })

  it('calls onError with fallback message on submit failure', async () => {
    mockCreateSource.mockRejectedValueOnce(new Error('Network error'))
    render(<AddSourceForm kind='news' />)
    const input = screen.getByRole('textbox') as HTMLInputElement
    fireEvent.change(input, { target: { value: 'https://example.com/feed.xml' } })
    fireEvent.submit(input.closest('form')!)
    await waitFor(() => {
      expect(mockOnError).toHaveBeenCalledWith(expect.any(Error), {
        fallback: 'Failed to add source',
        displayMessageByCode: expect.any(Object),
        tags: { form: 'add-source' },
      })
    })
  })

  it('locks the URL while the source is being added', async () => {
    const create = Promise.withResolvers<never>()
    mockCreateSource.mockReturnValueOnce(create.promise)
    render(<AddSourceForm kind='news' />)
    const input = screen.getByRole('textbox')
    fireEvent.change(input, { target: { value: 'https://example.com/feed.xml' } })
    fireEvent.submit(input.closest('form')!)

    expect(input).toBeDisabled()
    create.reject(new Error('Network error'))
    await waitFor(() => expect(input).toBeEnabled())
    expect(input).toHaveValue('https://example.com/feed.xml')
  })

  it('shows inline retry time and /plans link on 429 quota error when can_upgrade is true, and clears on URL edit', async () => {
    mockCreateSource.mockRejectedValueOnce(
      new ApiError('Contribution limit exceeded. Please try again later.', 429, {
        code: 'CONTRIBUTION_QUOTA_EXCEEDED',
        retry_after_seconds: 3_600,
        can_upgrade: true,
      }),
    )
    render(<AddSourceForm kind='podcast' />)
    const input = screen.getByRole('textbox') as HTMLInputElement
    fireEvent.change(input, { target: { value: 'https://example.com/feed.xml' } })
    fireEvent.submit(input.closest('form')!)

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent(
      'You have reached the source limit. You can try again in 1 hour.',
    )
    expect(screen.getByRole('link', { name: 'View plans' })).toHaveAttribute('href', '/plans')
    expect(mockOnError).not.toHaveBeenCalled()

    fireEvent.change(input, { target: { value: 'https://example.com/other.xml' } })
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('shows inline retry time without /plans link on 429 quota error when can_upgrade is false', async () => {
    mockCreateSource.mockRejectedValueOnce(
      new ApiError('Contribution limit exceeded. Please try again later.', 429, {
        code: 'CONTRIBUTION_QUOTA_EXCEEDED',
        retry_after_seconds: 300,
        can_upgrade: false,
      }),
    )
    render(<AddSourceForm kind='news' />)
    const input = screen.getByRole('textbox') as HTMLInputElement
    fireEvent.change(input, { target: { value: 'https://example.com/feed.xml' } })
    fireEvent.submit(input.closest('form')!)

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent(
      'You have reached the source limit. You can try again in 5 minutes.',
    )
    expect(screen.queryByRole('link', { name: 'View plans' })).toBeNull()
    expect(mockOnError).not.toHaveBeenCalled()
  })
})
