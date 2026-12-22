import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { toast } from 'sonner'
import { importRssFeeds, importTopics } from '@/lib/api/client/import-export'
import { loadImportFailures } from '@/lib/api/client/import-failures'
import { streamImportProgress } from '@/lib/api/client/import-stream'
import onError, { onSuccess } from '@/lib/on-error'
import { ImportExportManager } from '../import-export-manager'

vi.mock(import('@/lib/api/client/import-export'), async importOriginal => ({
  ...(await importOriginal()),
  importRssFeeds: vi.fn<VitestLooseMock>(),
  importTopics: vi.fn<VitestLooseMock>(),
}))
vi.mock(import('@/lib/api/client/import-failures'), async importOriginal => ({
  ...(await importOriginal()),
  loadImportFailures: vi.fn<VitestLooseMock>(),
}))
vi.mock(import('@/lib/api/client/import-stream'), () => ({
  streamImportProgress: vi.fn<VitestLooseMock>(),
}))
vi.mock(
  import('sonner'),
  () => ({ toast: { error: vi.fn<VitestLooseMock>() } }) as unknown as typeof import('sonner'),
)
vi.mock(import('@/lib/on-error'), () => ({
  default: vi.fn<VitestLooseMock>(),
  onSuccess: vi.fn<VitestLooseMock>(),
}))

const summary = {
  id: 'import-1',
  total_rows: 2,
  completed_rows: 1,
  failed_rows: 1,
  skipped_rows: 0,
  pending_rows: 0,
  completed_at: '2026-05-31T00:00:01.000Z',
  created_at: '2026-05-31T00:00:00.000Z',
}

function submit(label: string, value: string): HTMLTextAreaElement {
  const box = screen.getByLabelText<HTMLTextAreaElement>(label)
  fireEvent.change(box, { target: { value } })
  fireEvent.click(document.querySelector('[data-pw="import-urls-button"]')!)
  return box
}

describe('import results', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(importRssFeeds).mockResolvedValue({ import: summary, status_url: '/status' })
    vi.mocked(streamImportProgress).mockImplementation(
      async (_id, _onProgress, _signal, onCompleted) => {
        onCompleted?.({
          import: summary,
          rows: [],
          page_info: { has_next_page: false, end_cursor: null },
        } as unknown as Parameters<NonNullable<typeof onCompleted>>[0])
      },
    )
  })

  it('lists each address that failed with its reason and adds them back to the box', async () => {
    vi.mocked(loadImportFailures).mockResolvedValue([
      { id: 'row-2', input: 'not a url', status: 'error', error_code: 'INVALID_URL' },
      { id: 'row-3', input: 'https://example.com', status: 'error' },
    ])
    render(<ImportExportManager feedType='article' />)
    const box = submit('Source URLs to import', 'not a url\nhttps://example.com')

    expect(await screen.findByText('This is not a valid web address.')).toBeVisible()
    expect(screen.getByText('This could not be imported. Please try again.')).toBeVisible()
    fireEvent.change(box, { target: { value: 'https://new.example/feed' } })
    fireEvent.click(screen.getByRole('button', { name: 'Put these back in the box' }))

    expect(box.value).toBe('https://new.example/feed\nnot a url\nhttps://example.com')
    expect(screen.queryByText('This is not a valid web address.')).toBeNull()
  })

  it('says so when the failed addresses cannot be loaded', async () => {
    const error = new Error('offline')
    vi.mocked(loadImportFailures).mockRejectedValue(error)
    render(<ImportExportManager feedType='article' />)
    submit('Source URLs to import', 'not a url')

    await waitFor(() =>
      expect(onError).toHaveBeenCalledWith(error, {
        fallback: 'Could not load the addresses that failed.',
      }),
    )
  })

  it('stays quiet when the page closes while the failed addresses load', async () => {
    const closing = Promise.withResolvers<never>()
    vi.mocked(loadImportFailures).mockReturnValue(closing.promise)
    const { unmount } = render(<ImportExportManager feedType='article' />)
    submit('Source URLs to import', 'not a url')
    await waitFor(() => expect(loadImportFailures).toHaveBeenCalledOnce())

    unmount()
    closing.reject(new Error('aborted'))
    await closing.promise.catch(() => {})

    expect(onError).not.toHaveBeenCalled()
  })

  it('keeps topic names that were not imported in the box', async () => {
    vi.mocked(importTopics).mockResolvedValue({
      results: [
        { input: 'Tech', status: 'followed', entity_id: 'id-1' },
        { input: 'Bad topic', status: 'error', error: 'boom' },
      ],
    })
    render(<ImportExportManager feedType='topics' />)
    const box = submit('Topic names to import', 'Tech\nBad topic')

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        'Now following: 1. Not imported, still in the box: 1.',
      ),
    )
    expect(box.value).toBe('Bad topic')
  })

  it('clears the box when every topic was handled', async () => {
    vi.mocked(importTopics).mockResolvedValue({
      results: [{ input: 'New idea', status: 'recommendation_created' }],
    })
    render(<ImportExportManager feedType='topics' />)
    const box = submit('Topic names to import', 'New idea')

    await waitFor(() => expect(onSuccess).toHaveBeenCalledWith('Sent as suggestions: 1.'))
    expect(box.value).toBe('')
  })
})
