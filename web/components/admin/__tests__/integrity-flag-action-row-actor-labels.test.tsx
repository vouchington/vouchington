import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { IntegrityFlagResolvedActor } from '../integrity-flag-action-row'

describe('IntegrityFlagResolvedActor labels', () => {
  it('renders a link for a named active resolver', () => {
    render(
      <IntegrityFlagResolvedActor
        resolvedAt='2026-02-02T12:00:00Z'
        resolvedById='admin-1'
        resolverUsername='staff-mod'
        resolverDisplayName='Staff Mod'
        resolverIsDeleted={false}
      />,
    )
    expect(screen.getByRole('link', { name: 'by Staff Mod' })).toHaveAttribute(
      'href',
      '/user/staff-mod',
    )
  })

  it('renders Unnamed user for an unnamed active resolver', () => {
    render(
      <IntegrityFlagResolvedActor
        resolvedAt='2026-02-02T12:00:00Z'
        resolvedById='admin-1'
        resolverUsername={null}
        resolverDisplayName={null}
        resolverIsDeleted={false}
      />,
    )
    expect(screen.getByText('Unnamed user')).toBeInTheDocument()
    expect(screen.queryByText('Deleted user')).not.toBeInTheDocument()
  })

  it('renders Deleted user for a deleted resolver', () => {
    render(
      <IntegrityFlagResolvedActor
        resolvedAt='2026-02-02T12:00:00Z'
        resolvedById='admin-1'
        resolverUsername={null}
        resolverDisplayName={null}
        resolverIsDeleted
      />,
    )
    expect(screen.getByText('Deleted user')).toBeInTheDocument()
    expect(screen.queryByText('Unnamed user')).not.toBeInTheDocument()
  })
})
