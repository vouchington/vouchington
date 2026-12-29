import { act, configure, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { importRssFeeds, type ImportResult } from '@/lib/api/client/import-export'
import { loadImportFailures } from '@/lib/api/client/import-failures'
import { streamImportProgress } from '@/lib/api/client/import-stream'
import { CreateSourceForm } from '../create-source-form'

vi.mock(import('next/navigation'), async importOriginal => ({
  ...(await importOriginal()),
  useRouter: vi.fn<VitestLooseMock>(() => ({ push: vi.fn<VitestLooseMock>() })),
}))
vi.mock(import('@/lib/api/client/import-export'), () => ({
  importRssFeeds: vi.fn<VitestLooseMock>(),
}))
vi.mock(import('@/lib/api/client/import-stream'), () => ({
  streamImportProgress: vi.fn<VitestLooseMock>(),
}))
vi.mock(import('@/lib/api/client/import-failures'), async importOriginal => ({
  ...(await importOriginal()),
  loadImportFailures: vi.fn<VitestLooseMock>(),
}))

configure({ testIdAttribute: 'data-pw' })

const GOOD = 'https://good.example.test/feed.xml'
const BAD = 'https://bad.example.test/feed.xml'
const TYPED_SINCE = 'https://later.example.test/feed.xml'

function finishWith(counts: { completed: number; failed: number }) {
  vi.mocked(streamImportProgress).mockImplementationOnce(async (batchId, onProgress) =>
    onProgress({ batchId, ...counts, skipped: 0, total: 2, done: true }),
  )
}

function submitBoth() {
  render(<CreateSourceForm />)
  const textarea = screen.getByRole('textbox', { name: /RSS Feed URLs/i })
  fireEvent.change(textarea, { target: { value: `${GOOD}\n${BAD}` } })
  fireEvent.submit(textarea.closest('form')!)
  return textarea
}

describe('CreateSourceForm with addresses that fail', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(importRssFeeds).mockResolvedValue({
      import: { id: 'import-1', total_rows: 2 },
    } as Awaited<ReturnType<typeof importRssFeeds>>)
  })

  it('guards only the next addresses while an accepted batch imports', async () => {
    const stream = Promise.withResolvers<void>()
    vi.mocked(streamImportProgress).mockReturnValueOnce(stream.promise)
    const textarea = submitBoth()
    expect(textarea).toBeDisabled()
    expect(fireEvent(window, new Event('beforeunload', { cancelable: true }))).toBe(true)
    await waitFor(() => expect(textarea).toBeEnabled())
    expect(textarea).toHaveValue('')
    fireEvent.change(textarea, { target: { value: TYPED_SINCE } })
    expect(fireEvent(window, new Event('beforeunload', { cancelable: true }))).toBe(false)
    await act(async () => stream.resolve())
  })

  it('lists each failed address with its reason and puts it back below newer text', async () => {
    finishWith({ completed: 1, failed: 1 })
    vi.mocked(loadImportFailures).mockImplementationOnce(async (_id, _signal, onPage) =>
      onPage([
        { id: 'row-1', input: BAD, status: 'error', error_code: 'INVALID_URL' } as ImportResult,
      ]),
    )
    const textarea = submitBoth()

    expect(await screen.findByText(BAD)).toBeInTheDocument()
    expect(screen.getByText('This is not a valid web address.')).toBeInTheDocument()
    expect(textarea).toHaveValue('')
    fireEvent.change(textarea, { target: { value: TYPED_SINCE } })
    fireEvent.click(screen.getByTestId('import-failures-put-back'))

    expect(textarea).toHaveValue(`${TYPED_SINCE}\n${BAD}`)
    expect(textarea).toHaveFocus()
    expect(screen.queryByTestId('import-failures')).toBeNull()
  })

  it('does not ask for failures when every address was imported', async () => {
    finishWith({ completed: 2, failed: 0 })
    submitBoth()

    await waitFor(() =>
      expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '100'),
    )
    expect(loadImportFailures).not.toHaveBeenCalled()
  })

  it('says so when the failed addresses cannot be loaded', async () => {
    finishWith({ completed: 1, failed: 1 })
    vi.mocked(loadImportFailures).mockRejectedValueOnce(new TypeError('offline'))
    submitBoth()

    expect(await screen.findByText('Could not load the addresses that failed.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Submit Source' })).toBeInTheDocument()
  })
})
