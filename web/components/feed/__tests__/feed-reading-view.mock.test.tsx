import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { FeedStyleProvider } from '@/lib/preferences/feed-style-context'
import { navMockModule, createNavMock } from '@/test-helpers/next-navigation-mock'
import { FeedViewToggle } from '../feed-view-toggle'

vi.mock(import('next/navigation'), () => navMockModule)
const { replace } = createNavMock()
vi.mock(import('@/components/shared/view-mode-dropdown'), () => ({
  ViewModeDropdown: <T extends string>({
    options,
    onValueChange,
  }: {
    options: Array<{ label: string; value: T }>
    onValueChange: (value: T) => void
  }) => (
    <>
      {options.map(option => (
        <button
          key={option.value}
          type='button'
          onClick={() => onValueChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </>
  ),
}))

function renderToggle() {
  render(
    <FeedStyleProvider>
      <FeedViewToggle inline={false} />
    </FeedStyleProvider>,
  )
}

describe('news reading view choice', () => {
  beforeEach(() => {
    localStorage.clear()
    replace.mockClear()
    window.history.replaceState(null, '', '/news?unread=1')
  })

  it('offers full articles without selecting them by default', () => {
    renderToggle()
    expect(replace).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Full articles' }))
    expect(localStorage.getItem('news-reading-view')).toBe('inline')
    expect(replace).toHaveBeenCalledWith('/news?unread=1&reading=inline', { scroll: false })
  })

  it('restores a saved choice on a news URL without a mode', () => {
    localStorage.setItem('news-reading-view', 'inline')
    renderToggle()
    expect(replace).toHaveBeenCalledWith('/news?unread=1&reading=inline', { scroll: false })
  })
})
