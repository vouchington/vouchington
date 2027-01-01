import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { DomainsSearchForm } from '../domains-search-form'

const push = vi.hoisted(() => vi.fn<VitestLooseMock>())
vi.mock(import('next/navigation'), async importOriginal => ({
  ...(await importOriginal()),
  useRouter: vi.fn<VitestLooseMock>(() => ({ push })),
}))

describe('DomainsSearchForm clear button', () => {
  it('empties the field, keeps the focus in it, and does not submit', () => {
    render(<DomainsSearchForm defaultQuery='bank' />)
    const box = screen.getByRole('searchbox', { name: 'Search domains' })

    fireEvent.click(screen.getByRole('button', { name: 'Clear search' }))

    expect(box).toHaveValue('')
    expect(box).toHaveFocus()
    expect(screen.queryByRole('button', { name: 'Clear search' })).not.toBeInTheDocument()
    expect(push).not.toHaveBeenCalled()
  })
})
