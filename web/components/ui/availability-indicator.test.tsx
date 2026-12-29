import { render, screen } from '@testing-library/react'
import { describe, it, expect } from 'vitest'
import Link from 'next/link'
import { AvailabilityIndicator } from './availability-indicator'

describe('AvailabilityIndicator', () => {
  it.each(['idle', 'checking'] as const)('shows nothing while %s', status => {
    render(<AvailabilityIndicator status={status} />)
    expect(screen.getByRole('status')).toBeEmptyDOMElement()
  })

  it.each([
    ['available', 'slug available'],
    ['taken', 'slug is already taken'],
    ['error', 'Could not verify slug availability'],
  ] as const)('announces the %s result in the region that was there', (status, message) => {
    const { rerender } = render(<AvailabilityIndicator status='checking' />)
    const region = screen.getByRole('status')

    rerender(<AvailabilityIndicator status={status} />)

    expect(screen.getByRole('status')).toBe(region)
    expect(region).toHaveTextContent(message)
  })

  it('shows the available message with the label', () => {
    render(
      <AvailabilityIndicator
        status='available'
        label='topic slug'
      />,
    )
    const el = screen.getByText('topic slug available')
    expect(el).toBeInTheDocument()
    expect(el.closest('[data-pw="availability-indicator-available"]')).not.toBeNull()
  })

  it('shows the conflict children when taken with a conflict node', () => {
    render(
      <AvailabilityIndicator
        status='taken'
        label='community slug'
        conflict={<Link href='/c/foo'>Foo</Link>}
      />,
    )
    expect(screen.getByText('community slug used:')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Foo' })).toHaveAttribute('href', '/c/foo')
  })

  it('shows the generic taken message when there is no conflict node', () => {
    render(
      <AvailabilityIndicator
        status='taken'
        label='username'
      />,
    )
    expect(screen.getByText('username is already taken')).toBeInTheDocument()
  })

  it('shows the error message', () => {
    render(
      <AvailabilityIndicator
        status='error'
        label='slug'
      />,
    )
    expect(screen.getByText('Could not verify slug availability')).toBeInTheDocument()
  })

  it('defaults the label to "slug"', () => {
    render(<AvailabilityIndicator status='available' />)
    expect(screen.getByText('slug available')).toBeInTheDocument()
  })
})
