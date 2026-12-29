import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render } from '@testing-library/react'
import { createNavMock, navMockModule } from '@/test-helpers/next-navigation-mock'
import { RssFeedItemModalShell } from '../../rss-feed-item-modal-shell'

vi.mock(
  import('next/navigation'),
  () => navMockModule as unknown as typeof import('next/navigation'),
)

vi.mock(import('@/lib/i18n/use-translations'), () => ({
  useTranslations: () => (key: string) => key,
}))

const mockNav = createNavMock()
vi.mock(import('../../rss-item-navigation-context'), () => ({
  useRssItemNavigation: () => mockNav,
}))

const useRssItemNav = vi.hoisted(() => vi.fn<VitestLooseMock>())
vi.mock(import('@/lib/rss-item-nav-context'), () => ({ useRssItemNav }))

function listOf(orderedItemIds: string[]) {
  return {
    orderedItemIds,
    hasNextPage: false,
    loadingMore: false,
    loadMore: vi.fn<VitestLooseMock>(),
  }
}

describe('RssFeedItemModalShell after the shown article leaves the list', () => {
  it('still steps to both neighbors', () => {
    mockNav.setSearchParams('rss_item=item-3')
    mockNav.setPathname('/news')
    useRssItemNav.mockReturnValue(listOf(['item-1', 'item-3', 'item-5']))
    const shell = () => (
      <RssFeedItemModalShell
        closeUrl='/news'
        currentItemId='item-3'
        title='Item'
      >
        <div>content</div>
      </RssFeedItemModalShell>
    )
    const { rerender } = render(shell())

    // The list drops a hidden article before its replacement has loaded.
    useRssItemNav.mockReturnValue(listOf(['item-1', 'item-5']))
    rerender(shell())

    fireEvent.keyDown(window, { key: 'ArrowRight' })
    expect(mockNav.push).toHaveBeenLastCalledWith('/news?rss_item=item-5', 'key')
    fireEvent.keyDown(window, { key: 'ArrowLeft' })
    expect(mockNav.push).toHaveBeenLastCalledWith('/news?rss_item=item-1', 'key')
  })

  it('still steps to both neighbors from a replacement that left with it', () => {
    mockNav.setSearchParams('rss_item=item-3')
    mockNav.setPathname('/news')
    useRssItemNav.mockReturnValue(listOf(['item-1', 'item-3', 'item-4', 'item-5']))
    const shell = (currentItemId: string) => (
      <RssFeedItemModalShell
        closeUrl='/news'
        currentItemId={currentItemId}
        title='Item'
      >
        <div>content</div>
      </RssFeedItemModalShell>
    )
    const { rerender } = render(shell('item-3'))

    // Hiding a story's main article drops the whole story, its next article included.
    useRssItemNav.mockReturnValue(listOf(['item-1', 'item-5']))
    rerender(shell('item-4'))

    fireEvent.keyDown(window, { key: 'ArrowRight' })
    expect(mockNav.push).toHaveBeenLastCalledWith('/news?rss_item=item-5', 'key')
    fireEvent.keyDown(window, { key: 'ArrowLeft' })
    expect(mockNav.push).toHaveBeenLastCalledWith('/news?rss_item=item-1', 'key')
  })

  it('loads the next page when the removed articles were the last ones', () => {
    mockNav.setSearchParams('rss_item=item-3')
    mockNav.setPathname('/news')
    const list = listOf(['item-1', 'item-3'])
    useRssItemNav.mockReturnValue(list)
    const shell = (currentItemId: string) => (
      <RssFeedItemModalShell
        closeUrl='/news'
        currentItemId={currentItemId}
        title='Item'
      >
        <div>content</div>
      </RssFeedItemModalShell>
    )
    const { rerender } = render(shell('item-3'))

    useRssItemNav.mockReturnValue({ ...list, orderedItemIds: ['item-1'], hasNextPage: true })
    rerender(shell('item-4'))
    fireEvent.keyDown(window, { key: 'ArrowRight' })

    expect(list.loadMore).toHaveBeenCalledOnce()
  })
})
