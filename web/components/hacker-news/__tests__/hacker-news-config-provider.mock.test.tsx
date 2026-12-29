import '@/test-helpers/i18n/mock-json-messages'
import { useState } from 'react'
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { createNavMock, navMockModule } from '@/test-helpers/next-navigation-mock'
import { HackerNewsConfigProvider } from '../hacker-news-config-provider'
import { HackerNewsFilterToggle } from '../hacker-news-filter-toggle'

vi.mock(
  import('next/navigation'),
  () => navMockModule as unknown as typeof import('next/navigation'),
)
const nav = createNavMock()

function PersistentPlayer() {
  const [playing, setPlaying] = useState(false)
  return (
    <button
      type='button'
      onClick={() => setPlaying(true)}
    >
      {playing ? 'Playing episode' : 'Play episode'}
    </button>
  )
}

describe('HackerNewsConfigProvider', () => {
  it('updates server configuration without resetting descendant state', () => {
    nav.reset()
    const view = render(
      <HackerNewsConfigProvider
        initialConfig={{ references_visible: true, post_time_range_cap: '1y' }}
      >
        <PersistentPlayer />
        <HackerNewsFilterToggle searchKind='news' />
      </HackerNewsConfigProvider>,
    )
    expect(screen.getByRole('checkbox')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Play episode' }))
    view.rerender(
      <HackerNewsConfigProvider
        initialConfig={{ references_visible: false, post_time_range_cap: '1m' }}
      >
        <PersistentPlayer />
        <HackerNewsFilterToggle searchKind='news' />
      </HackerNewsConfigProvider>,
    )
    expect(screen.getByRole('button', { name: 'Playing episode' })).toBeInTheDocument()
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument()
  })
})
