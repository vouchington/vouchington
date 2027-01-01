import { act, fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { DomainsSearchForm } from '../domains-search-form'

vi.mock(import('next/navigation'), async importOriginal => ({
  ...(await importOriginal()),
  useRouter: vi.fn<VitestLooseMock>(() => ({ push: vi.fn<VitestLooseMock>() })),
}))

describe('DomainsSearchForm after Back', () => {
  it('shows the values of the address and keeps the focus', () => {
    const { rerender } = render(
      <DomainsSearchForm
        isAdmin
        defaultQuery='bank'
        defaultBlocked='true'
        defaultCrawlable='false'
      />,
    )
    const box = screen.getByRole('searchbox', { name: 'Search domains' })
    act(() => box.focus())

    rerender(<DomainsSearchForm isAdmin />)

    expect(box).toHaveValue('')
    expect(box).toHaveFocus()
    fireEvent.click(screen.getByRole('button', { name: 'Filters' }))
    expect(screen.getByRole('combobox', { name: 'Blocked filter' })).toHaveTextContent(
      'All (blocked)',
    )
    expect(screen.getByRole('combobox', { name: 'Crawlable filter' })).toHaveTextContent(
      'All (crawlable)',
    )
  })
})
