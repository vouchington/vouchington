import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { CopyrightGuestCapabilityRows } from './copyright-staff-guest-capability-rows'

describe('CopyrightGuestCapabilityRows', () => {
  it('wraps active guest capability action buttons on narrow viewports', () => {
    render(
      <CopyrightGuestCapabilityRows
        list={{
          status: 'ready',
          rows: [
            {
              id: 'cap-1',
              issued_at: '2026-08-30T12:00:00.000Z',
              issued_by_id: 'staff-1',
              issued_by_username: 'mod',
              expires_at: '2026-09-08T12:00:00.000Z',
              revoked_at: null,
              status: 'active',
            },
          ],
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

    expect(screen.getByRole('button', { name: 'Request information' }).parentElement).toHaveClass(
      'flex',
      'flex-wrap',
    )
  })
})
