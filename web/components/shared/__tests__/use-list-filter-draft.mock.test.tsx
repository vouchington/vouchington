import { act, renderHook } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createNavMock, navMockModule } from '@/test-helpers/next-navigation-mock'
import { recordFilter } from '@/lib/api/client/reader-interaction'
import { useListFilterDraft } from '../use-list-filter-draft'

vi.mock(
  import('next/navigation'),
  () => navMockModule as unknown as typeof import('next/navigation'),
)
vi.mock(import('@/lib/api/client/reader-interaction'), () => ({
  recordFilter: vi.fn<typeof recordFilter>(),
  recordSearch: vi.fn<typeof import('@/lib/api/client/reader-interaction').recordSearch>(),
}))

const mockNav = createNavMock()

describe('useListFilterDraft', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockNav.reset()
  })

  it('does not record a choice that a later filter replaced', () => {
    const { result } = renderHook(() => useListFilterDraft('posts', ['time_range', 'hacker_news']))

    act(() => result.current.update({ time_range: '1y' }, ['posts', 'time_range', '1y']))
    act(() =>
      result.current.update({ hacker_news: '1', time_range: '1m' }, ['posts', 'hacker_news', '1']),
    )
    act(() => result.current.apply({}))

    expect(recordFilter).toHaveBeenCalledExactlyOnceWith('posts', 'hacker_news', '1')
  })
})
