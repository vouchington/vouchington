import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { EmptyState } from './empty-state'

describe('EmptyState', () => {
  it('renders its text and a decorative icon', () => {
    const { container } = render(
      <EmptyState
        title='No results found'
        description='Try another search'
      />,
    )
    expect(container.querySelector('[data-pw="empty-state"]')).not.toBeNull()
    const icon = container.querySelector('svg')
    expect(icon).toHaveAttribute('aria-hidden', 'true')
    expect(screen.getByText('No results found')).toBeInTheDocument()
  })

  it('renders optional action', () => {
    render(
      <EmptyState
        title='No posts'
        description='Create one'
      >
        <button type='button'>Create</button>
      </EmptyState>,
    )
    expect(screen.getByRole('button', { name: 'Create' })).toBeInTheDocument()
  })
})
