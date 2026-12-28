import { describe, expect, it, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { ApiError } from '@vouchington/api-client'
import type { ReactNode } from 'react'
import * as clientApi from '@/lib/api/client'
import * as importExportApi from '@/lib/api/client/import-export'
import * as importStreamApi from '@/lib/api/client/import-stream'
import * as sourceImportApi from '@/lib/api/client/source-import'
import { CreateSourceForm } from '../create-source-form'
import { expectTextareaCmdEnterSubmits } from '@/test-helpers/form-keyboard'

vi.mock(
  import('next/navigation'),
  () =>
    ({
      useRouter: () => ({ push: vi.fn<VitestLooseMock>() }),
    }) as unknown as typeof import('next/navigation'),
)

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

vi.mock(import('@/lib/api/client'), () => ({
  createSource: vi.fn<VitestLooseMock>(),
}))

vi.mock(import('@/lib/api/client/source-import'), async importOriginal => ({
  ...(await importOriginal()),
  waitForSourceImport: vi.fn<VitestLooseMock>().mockResolvedValue({
    entityId: 'feed-id',
    topicSlug: 'test-feed',
  }),
}))

vi.mock(import('@/lib/api/client/import-export'), () => ({
  importRssFeeds: vi.fn<VitestLooseMock>(),
}))

vi.mock(import('@/lib/api/client/import-stream'), () => ({
  streamImportProgress: vi.fn<VitestLooseMock>(),
}))

const mockImport = {
  id: 'import-id-456',
  total_rows: 2,
  completed_rows: 0,
  failed_rows: 0,
  skipped_rows: 0,
  pending_rows: 2,
  completed_at: null,
  created_at: '2026-05-31T00:00:00.000Z',
}

describe('CreateSourceForm', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(sourceImportApi.waitForSourceImport).mockResolvedValue({
      entityId: 'feed-id',
      topicSlug: 'test-feed',
    })
    vi.mocked(importStreamApi.streamImportProgress).mockResolvedValue(undefined)
  })

  it('renders textarea and submit button', () => {
    render(<CreateSourceForm />)

    expect(screen.getByRole('textbox', { name: /RSS Feed URLs/i })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Submit Source' })).toBeInTheDocument()
  })

  it('submit button is disabled when textarea is empty', () => {
    render(<CreateSourceForm />)

    const button = screen.getByRole('button', { name: 'Submit Source' }) as HTMLButtonElement
    expect(button.disabled).toBe(true)
  })

  it('always calls createSource with follow: true', async () => {
    vi.mocked(clientApi.createSource).mockResolvedValue({
      import: { ...mockImport, total_rows: 1, pending_rows: 1 },
      status_url: `/api/v1/my/import/rss-feeds/${mockImport.id}`,
    })

    render(<CreateSourceForm />)

    const textarea = screen.getByRole('textbox', { name: /RSS Feed URLs/i })
    fireEvent.change(textarea, { target: { value: 'https://example.com/feed.xml' } })

    const form = textarea.closest('form')!
    fireEvent.submit(form)

    await waitFor(() => {
      expect(vi.mocked(clientApi.createSource)).toHaveBeenCalledWith({
        rss_feed_url: 'https://example.com/feed.xml',
        follow: true,
      })
    })
  })

  it('locks the URLs only until a batch is accepted', async () => {
    type Accepted = Awaited<ReturnType<typeof importExportApi.importRssFeeds>>
    const accept = Promise.withResolvers<Accepted>()
    vi.mocked(importExportApi.importRssFeeds).mockReturnValueOnce(accept.promise)
    vi.mocked(importStreamApi.streamImportProgress).mockReturnValueOnce(new Promise(() => {}))
    render(<CreateSourceForm />)
    const textarea = screen.getByRole('textbox', { name: /RSS Feed URLs/i })
    fireEvent.change(textarea, {
      target: { value: 'https://a.com/feed.xml\nhttps://b.com/feed.xml' },
    })
    fireEvent.submit(textarea.closest('form')!)

    expect(textarea).toBeDisabled()
    accept.resolve({
      import: mockImport,
      status_url: `/api/v1/my/import/rss-feeds/${mockImport.id}`,
    })
    await waitFor(() => expect(textarea).toBeEnabled())
    expect(textarea).toHaveValue('')
    fireEvent.change(textarea, { target: { value: 'https://c.com/feed.xml' } })
    expect(screen.getByRole('button', { name: 'Submitting...' })).toBeDisabled()
  })

  it('calls importRssFeeds then streams progress for multiple URLs', async () => {
    vi.mocked(importExportApi.importRssFeeds).mockResolvedValue({
      import: mockImport,
      status_url: `/api/v1/my/import/rss-feeds/${mockImport.id}`,
    })

    render(<CreateSourceForm />)

    const textarea = screen.getByRole('textbox', { name: /RSS Feed URLs/i })
    fireEvent.change(textarea, {
      target: { value: 'https://a.com/feed.xml\nhttps://b.com/feed.xml' },
    })

    const form = textarea.closest('form')!
    fireEvent.submit(form)

    await waitFor(() => {
      expect(vi.mocked(importExportApi.importRssFeeds)).toHaveBeenCalledWith({
        urls: ['https://a.com/feed.xml', 'https://b.com/feed.xml'],
        should_follow_imported_feeds: true,
      })
    })
    await waitFor(() => {
      expect(vi.mocked(importStreamApi.streamImportProgress)).toHaveBeenCalledWith(
        mockImport.id,
        expect.any(Function),
        expect.anything(), // AbortSignal
      )
    })
  })

  it('Cmd+Enter and Ctrl+Enter on the URL textarea submit the form; plain Enter does not', () => {
    vi.mocked(clientApi.createSource).mockResolvedValue({
      import: { ...mockImport, total_rows: 1, pending_rows: 1 },
      status_url: `/api/v1/my/import/rss-feeds/${mockImport.id}`,
    })

    render(<CreateSourceForm />)

    const textarea = screen.getByRole('textbox', {
      name: /RSS Feed URLs/i,
    }) as HTMLTextAreaElement
    fireEvent.change(textarea, { target: { value: 'https://example.com/feed.xml' } })

    // Listen for the native submit event so we can assert each keypress dispatches a submit;
    // the form's React onSubmit guards re-entry via the loading flag.
    const onSubmit = vi.fn<VitestLooseMock>()
    textarea.form!.addEventListener('submit', onSubmit)
    expectTextareaCmdEnterSubmits({ textarea, onSubmit })
  })

  it('shows skipped source follows and completes progress at the follow limit', async () => {
    vi.mocked(importExportApi.importRssFeeds).mockResolvedValue({
      import: mockImport,
      status_url: `/api/v1/my/import/rss-feeds/${mockImport.id}`,
    })
    vi.mocked(importStreamApi.streamImportProgress).mockImplementationOnce(
      async (_id, onProgress) => {
        onProgress({
          batchId: mockImport.id,
          completed: 0,
          failed: 0,
          skipped: 2,
          total: 2,
          done: true,
        })
      },
    )
    render(<CreateSourceForm />)
    const textarea = screen.getByRole('textbox', { name: /RSS Feed URLs/i })
    fireEvent.change(textarea, {
      target: { value: 'https://a.example.test/feed.xml\nhttps://b.example.test/feed.xml' },
    })
    fireEvent.submit(textarea.closest('form')!)
    expect(
      await screen.findByText(
        'Done. 0 imported, 0 failed, 2 skipped. 2 skipped because the follow limit was reached.',
      ),
    ).toBeVisible()
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '100')
  })

  it('displays progress indicator after batch submission', async () => {
    vi.mocked(importExportApi.importRssFeeds).mockResolvedValue({
      import: mockImport,
      status_url: `/api/v1/my/import/rss-feeds/${mockImport.id}`,
    })

    render(<CreateSourceForm />)

    const textarea = screen.getByRole('textbox', { name: /RSS Feed URLs/i })
    fireEvent.change(textarea, {
      target: { value: 'https://a.com/feed.xml\nhttps://b.com/feed.xml' },
    })

    const form = textarea.closest('form')!
    fireEvent.submit(form)

    await waitFor(() => {
      expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '0')
    })
    expect(screen.getByText(/Processing|Done/)).toBeInTheDocument()
  })

  it('announces a failed single-source submission', async () => {
    vi.mocked(clientApi.createSource).mockRejectedValueOnce(new ApiError('Feed unreachable', 422))
    render(<CreateSourceForm />)
    const textarea = screen.getByRole('textbox', { name: /RSS Feed URLs/i })
    fireEvent.change(textarea, { target: { value: 'https://example.com/feed.xml' } })
    fireEvent.submit(textarea.closest('form')!)
    expect(await screen.findByRole('alert')).toHaveTextContent('Feed unreachable')
  })

  it('shows inline retry time and /plans link when single-source submission hits quota', async () => {
    vi.mocked(clientApi.createSource).mockRejectedValueOnce(
      new ApiError('Contribution limit exceeded. Please try again later.', 429, {
        code: 'CONTRIBUTION_QUOTA_EXCEEDED',
        retry_after_seconds: 1_800,
        can_upgrade: true,
      }),
    )

    render(<CreateSourceForm />)
    const textarea = screen.getByRole('textbox', { name: /RSS Feed URLs/i })
    fireEvent.change(textarea, { target: { value: 'https://example.com/feed.xml' } })
    fireEvent.submit(textarea.closest('form')!)

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent(
      'You have reached the source limit. You can try again in 30 minutes.',
    )
    expect(screen.getByRole('link', { name: 'View plans' })).toHaveAttribute('href', '/plans')
  })
})
