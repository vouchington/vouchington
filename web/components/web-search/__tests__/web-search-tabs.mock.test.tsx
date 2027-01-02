import { fireEvent, render, screen } from '@testing-library/react'
import { useRouter } from 'next/navigation'
import { describe, expect, it, vi } from 'vitest'
import { WebSearchTabs } from '../web-search-tabs'

const push = vi.fn<ReturnType<typeof useRouter>['push']>()
vi.mock(import('next/navigation'), async importOriginal => ({
  ...(await importOriginal()),
  useRouter: () => ({ push }) as unknown as ReturnType<typeof useRouter>,
}))

describe('Web Search order', () => {
  it('opens the chosen order and keeps the tab and the search', () => {
    render(
      <WebSearchTabs
        scope='community'
        query='tea'
      />,
    )
    fireEvent.click(screen.getByRole('combobox'))
    fireEvent.click(screen.getByRole('option', { name: 'Most vouched' }))
    expect(push).toHaveBeenCalledWith('/web-search?scope=community&query=tea&sort=most_vouched', {
      scroll: false,
    })
  })
})
