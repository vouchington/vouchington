import { act, fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { CopyrightGuestCapabilityRows } from './copyright-staff-guest-capability-rows'

const capability = {
  id: 'cap-1',
  issued_at: '2026-08-30T12:00:00.000Z',
  issued_by_id: 'staff-1',
  issued_by_username: 'mod',
  expires_at: '2026-09-08T12:00:00.000Z',
  revoked_at: null,
  status: 'active' as const,
}

function rows(hasNextPage: boolean, onLoadOlder = vi.fn<() => void>()) {
  return (
    <CopyrightGuestCapabilityRows
      list={{
        status: 'ready',
        rows: [capability],
        endCursor: hasNextPage ? 'next' : null,
        hasNextPage,
        reload: vi.fn<() => void>(),
        loadOlder: vi.fn<() => Promise<void>>(),
      }}
      pending={false}
      onRequest={vi.fn<(id: string) => void>()}
      onRevoke={vi.fn<(id: string) => void>()}
      onLoadOlder={onLoadOlder}
    />
  )
}

describe('CopyrightGuestCapabilityRows', () => {
  it('offers information requests for active guest access', () => {
    render(rows(false))

    expect(screen.getByRole('button', { name: 'Request information' })).toBeVisible()
  })

  it('announces a list that could not be loaded', () => {
    render(
      <CopyrightGuestCapabilityRows
        list={{
          status: 'failed',
          rows: [],
          endCursor: null,
          hasNextPage: false,
          reload: vi.fn<() => void>(),
          loadOlder: vi.fn<() => Promise<void>>(),
        }}
        pending={false}
        onRequest={vi.fn<(id: string) => void>()}
        onRevoke={vi.fn<(id: string) => void>()}
        onLoadOlder={vi.fn<() => void>()}
      />,
    )

    expect(screen.getByRole('alert')).toHaveTextContent('Could not load guest access.')
  })

  it('keeps the keyboard focus in the list after the last page', () => {
    const onLoadOlder = vi.fn<() => void>()
    const { rerender } = render(rows(true, onLoadOlder))
    const button = screen.getByRole('button', { name: 'Load older guest access' })
    act(() => button.focus())
    fireEvent.click(button)
    expect(onLoadOlder).toHaveBeenCalledOnce()

    rerender(rows(false))

    expect(screen.getByText('End of list')).toHaveFocus()
  })
})
