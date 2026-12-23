import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '@vouchington/api-client'
import type { ImportResult, RssFeedImportStatus } from '../import-export'

vi.mock(
  import('../instance'),
  () =>
    ({ clientApi: { get: vi.fn<VitestLooseMock>() } }) as unknown as typeof import('../instance'),
)

import { loadImportFailures } from '../import-failures'
import { clientApi } from '../instance'

const failed = (id: string): ImportResult => ({ id, input: id, status: 'error' })
const followed: ImportResult = { id: 'ok', input: 'ok', status: 'followed' }
const get = vi.mocked(clientApi.get)

function status(rows: ImportResult[], failedRows: number, after: string | null) {
  return {
    import: { id: 'import/1', failed_rows: failedRows },
    rows,
    page_info: { has_next_page: after !== null, end_cursor: after },
  } as unknown as RssFeedImportStatus
}

describe('loadImportFailures', () => {
  const onPage = vi.fn<(failures: ImportResult[]) => void>()
  const load = () => loadImportFailures('import/1', new AbortController().signal, onPage)

  beforeEach(() => {
    vi.useFakeTimers()
    vi.resetAllMocks()
  })
  afterEach(() => vi.useRealTimers())

  it('hands over each page until every failed row is found', async () => {
    get
      .mockResolvedValueOnce(status([failed('a'), followed], 2, 'next'))
      .mockResolvedValueOnce(status([followed, failed('b')], 2, 'more'))

    await load()

    expect(onPage.mock.calls).toStrictEqual([[[failed('a')]], [[failed('b')]]])
    expect(get.mock.calls.map(([path, options]) => [path, options?.searchParams])).toStrictEqual([
      ['/api/v1/my/import/rss-feeds/import%2F1', undefined],
      ['/api/v1/my/import/rss-feeds/import%2F1', { after: 'next' }],
    ])
  })

  it('stops at the last page', async () => {
    get.mockResolvedValueOnce(status([failed('a')], 2, null))

    await load()

    expect(onPage.mock.calls).toStrictEqual([[[failed('a')]]])
    expect(get).toHaveBeenCalledOnce()
  })

  it('tries a page again after a passing error', async () => {
    get
      .mockResolvedValueOnce(status([failed('a')], 2, 'next'))
      .mockRejectedValueOnce(new ApiError('Unavailable', 503))
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce(status([failed('b')], 2, null))

    await Promise.all([load(), vi.advanceTimersByTimeAsync(2000)])

    expect(onPage.mock.calls).toStrictEqual([[[failed('a')]], [[failed('b')]]])
  })

  it('keeps the first page when a later page keeps failing', async () => {
    const error = new ApiError('Unavailable', 503)
    get.mockResolvedValueOnce(status([failed('a')], 2, 'next')).mockRejectedValue(error)

    await Promise.all([expect(load()).rejects.toBe(error), vi.advanceTimersByTimeAsync(3000)])

    expect(onPage.mock.calls).toStrictEqual([[[failed('a')]]])
    expect(get).toHaveBeenCalledTimes(4)
  })

  it('does not repeat a read that was refused', async () => {
    const error = new ApiError('Not found', 404)
    get.mockRejectedValue(error)

    await expect(load()).rejects.toBe(error)
    expect(get).toHaveBeenCalledOnce()
  })
})
