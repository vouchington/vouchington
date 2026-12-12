import { describe, expect, it, vi } from 'vitest'
import { loadSeriesRelationships, removeSeriesRelationship } from './experience-series'

const { get, remove } = vi.hoisted(() => ({
  get: vi.fn<VitestLooseMock>(),
  remove: vi.fn<VitestLooseMock>(),
}))
vi.mock(
  import('./instance'),
  () => ({ clientApi: { get, delete: remove } }) as unknown as typeof import('./instance'),
)

describe('series management requests', () => {
  it('passes the continuation cursor unchanged', async () => {
    const page = {
      results: [],
      page_info: { has_next_page: false, start_cursor: null, end_cursor: null },
    }
    get.mockResolvedValueOnce(page)
    await expect(loadSeriesRelationships('cursor+/=')).resolves.toEqual(page)
    expect(get).toHaveBeenCalledWith('/api/v1/my/experience-series', {
      searchParams: { after: 'cursor+/=' },
    })
  })
  it.each(['follow', 'subscribe'] as const)(
    'removes only the selected %s relationship',
    async predicate => {
      await removeSeriesRelationship('series/key', predicate)
      expect(remove).toHaveBeenLastCalledWith(
        `/api/v1/my/experience-series/series%2Fkey/${predicate}`,
      )
    },
  )
})
