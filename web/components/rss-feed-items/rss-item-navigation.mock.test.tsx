import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { useRssItemNavigation } from './rss-item-navigation-context'
import { RssItemNavigation } from './rss-item-navigation'

vi.mock(import('@/lib/on-error'), () => ({
  default: vi.fn<() => string>(() => 'Could not load item'),
}))

function Controls() {
  const navigation = useRssItemNavigation()
  return (
    <>
      <button
        type='button'
        onClick={() => navigation.push('/news?rss_item=previous')}
      >
        Previous
      </button>
      <button
        type='button'
        onClick={() => navigation.push('/news')}
      >
        Close
      </button>
      {navigation.error}
    </>
  )
}

describe('RSS item navigation', () => {
  it('keeps the current item after a failed previous request and closes locally', async () => {
    const load = vi.fn<(id: string) => Promise<null>>().mockRejectedValue(new Error('offline'))
    render(
      <RssItemNavigation loadItemAction={load}>
        <Controls />
      </RssItemNavigation>,
    )
    fireEvent.click(screen.getByText('Previous'))
    expect(await screen.findByText('Could not load item')).toBeVisible()
    fireEvent.click(screen.getByText('Close'))
    expect(screen.queryByText('Previous')).toBeNull()
    expect(load).toHaveBeenCalledExactlyOnceWith('previous')
  })

  it('closes while a step that never commits is still pending', () => {
    const load = vi.fn<(id: string) => Promise<null>>().mockReturnValue(new Promise(() => {}))
    render(
      <RssItemNavigation loadItemAction={load}>
        <Controls />
      </RssItemNavigation>,
    )
    fireEvent.click(screen.getByText('Previous'))
    fireEvent.click(screen.getByText('Close'))
    expect(screen.queryByText('Previous')).toBeNull()
  })

  it('keeps the item and allows another try after the API call times out', async () => {
    const load = vi
      .fn<(id: string) => Promise<null>>()
      .mockRejectedValue(new DOMException('The operation timed out.', 'TimeoutError'))
    render(
      <RssItemNavigation loadItemAction={load}>
        <Controls />
      </RssItemNavigation>,
    )
    fireEvent.click(screen.getByText('Previous'))
    expect(await screen.findByText('Could not load item')).toBeVisible()
    fireEvent.click(screen.getByText('Previous'))
    expect(load).toHaveBeenCalledTimes(2)
  })
})
