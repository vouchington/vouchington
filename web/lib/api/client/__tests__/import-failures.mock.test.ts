import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ImportResult, RssFeedImportStatus } from '../import-export'

vi.mock(
  import('../instance'),
  () =>
    ({ clientApi: { get: vi.fn<VitestLooseMock>() } }) as unknown as typeof import('../instance'),
)

import { loadImportFailures } from '../import-failures'
import { clientApi } from '../instance'

const { signal } = new AbortController()
const failed = (id: string): ImportResult => ({ id, input: id, status: 'error' })
const followed: ImportResult = { id: 'ok', input: 'ok', status: 'followed' }

function status(rows: ImportResult[], failedRows: number, after: string | null) {
  return {
    import: { id: 'import/1', failed_rows: failedRows },
    rows,
    page_info: { has_next_page: after !== null, end_cursor: after },
  } as unknown as RssFeedImportStatus
}

describe('loadImportFailures', () => {
  beforeEach(() => vi.clearAllMocks())

  it('reads later pages until every failed row is found', async () => {
    vi.mocked(clientApi.get).mockResolvedValueOnce(status([followed, failed('b')], 2, 'more'))

    await expect(
      loadImportFailures(status([failed('a'), followed], 2, 'next'), signal),
    ).resolves.toStrictEqual([failed('a'), failed('b')])
    expect(clientApi.get).toHaveBeenCalledExactlyOnceWith(
      '/api/v1/my/import/rss-feeds/import%2F1',
      { searchParams: { after: 'next' }, signal },
    )
  })

  it('stops at the last page', async () => {
    await expect(loadImportFailures(status([failed('a')], 2, null), signal)).resolves.toStrictEqual(
      [failed('a')],
    )
    expect(clientApi.get).not.toHaveBeenCalled()
  })
})
