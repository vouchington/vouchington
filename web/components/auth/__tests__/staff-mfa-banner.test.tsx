import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import { StaffMfaBanner } from '../staff-mfa-banner'

describe('StaffMfaBanner', () => {
  it('renders nothing for a session that lacks no staff role', () => {
    const { container } = render(<StaffMfaBanner required={false} />)
    expect(container.firstChild).toBeNull()
  })

  it('says what to do and links to the sign-in settings', () => {
    render(<StaffMfaBanner required />)

    expect(
      screen.getByText('Set up two-factor sign-in to use your staff tools'),
    ).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Set up two-factor sign-in' })).toHaveAttribute(
      'href',
      '/my/identity',
    )
  })
})
