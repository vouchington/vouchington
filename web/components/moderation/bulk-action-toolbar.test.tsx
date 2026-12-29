import '@/test-helpers/next-navigation.mock-support'
import { fireEvent, render, screen } from '@testing-library/react'
import type { ComponentProps } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { BulkActionToolbar, type ModerationBulkAction } from './bulk-action-toolbar'

function renderToolbar(overrides: Partial<ComponentProps<typeof BulkActionToolbar>> = {}) {
  const onActionChange = vi.fn<(action: ModerationBulkAction | null) => void>()
  const onClearSelection = vi.fn<() => void>()
  const onConfirm = vi.fn<(action: ModerationBulkAction) => void>()
  const onRemoveReasonChange = vi.fn<(value: string) => void>()

  const result = render(
    <BulkActionToolbar
      action={null}
      removeReason=''
      selectedCount={2}
      onActionChange={onActionChange}
      onClearSelection={onClearSelection}
      onConfirm={onConfirm}
      onRemoveReasonChange={onRemoveReasonChange}
      {...overrides}
    />,
  )

  return {
    ...result,
    onActionChange,
    onClearSelection,
    onConfirm,
    onRemoveReasonChange,
  }
}

describe('BulkActionToolbar', () => {
  it('shows only an empty status region when no items are selected', () => {
    renderToolbar({ selectedCount: 0 })

    expect(screen.getByRole('status')).toBeEmptyDOMElement()
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
    expect(screen.queryByText(/selected/)).not.toBeInTheDocument()
  })

  it('announces the result of an action that left nothing selected', () => {
    const props = {
      action: null,
      removeReason: '',
      onActionChange: vi.fn<(action: ModerationBulkAction | null) => void>(),
      onClearSelection: vi.fn<() => void>(),
      onConfirm: vi.fn<(action: ModerationBulkAction) => void>(),
    }
    const { rerender } = render(
      <BulkActionToolbar
        {...props}
        selectedCount={2}
      />,
    )
    const status = screen.getByRole('status')

    rerender(
      <BulkActionToolbar
        {...props}
        selectedCount={0}
        message='2 succeeded'
      />,
    )

    expect(screen.getByRole('status')).toBe(status)
    expect(status).toHaveTextContent('2 succeeded')
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })

  it('announces a bulk result in a region that is there before the result', () => {
    const props = {
      action: null,
      removeReason: '',
      selectedCount: 2,
      onActionChange: vi.fn<(action: ModerationBulkAction | null) => void>(),
      onClearSelection: vi.fn<() => void>(),
      onConfirm: vi.fn<(action: ModerationBulkAction) => void>(),
    }
    const { rerender } = render(<BulkActionToolbar {...props} />)
    const status = screen.getByRole('status')
    expect(status).toBeEmptyDOMElement()

    rerender(
      <BulkActionToolbar
        {...props}
        message='1 succeeded, 1 failed'
      />,
    )

    expect(status).toHaveTextContent('1 succeeded, 1 failed')
  })

  it('renders selected count and bulk action selectors', () => {
    const { container } = renderToolbar({ selectedCount: 1 })

    expect(screen.getByText('1 item selected')).toBeInTheDocument()
    expect(container.querySelector('[data-pw="moderation-selected-count"]')).not.toBeNull()
    expect(container.querySelector('[data-pw="bulk-dismiss-button"]')).not.toBeNull()
    expect(container.querySelector('[data-pw="bulk-remove-button"]')).not.toBeNull()

    const banButton = screen.getByRole('button', { name: /ban user/i })
    expect(banButton).toBeDisabled()
    expect(banButton).toHaveAttribute(
      'title',
      'Bulk user bans depend on the community ban model in #4801.',
    )

    const escalateButton = screen.getByRole('button', { name: /escalate/i })
    expect(escalateButton).toBeDisabled()
    expect(escalateButton).toHaveAttribute(
      'title',
      'Bulk escalation depends on claim/assign and escalation queues in #4820.',
    )
  })

  it('starts bulk actions and clears selection from toolbar buttons', () => {
    const { onActionChange, onClearSelection } = renderToolbar()

    fireEvent.click(screen.getByRole('button', { name: /dismiss/i }))
    fireEvent.click(screen.getByRole('button', { name: /remove/i }))
    fireEvent.click(screen.getByRole('button', { name: /clear/i }))

    expect(onActionChange).toHaveBeenNthCalledWith(1, 'dismiss')
    expect(onActionChange).toHaveBeenNthCalledWith(2, 'remove')
    expect(onClearSelection).toHaveBeenCalledOnce()
  })

  it('disables removal when the viewer cannot remove reported content', () => {
    renderToolbar({ canRemove: false })

    const removeButton = screen.getByRole('button', { name: /remove/i })
    expect(removeButton).toBeDisabled()
    expect(removeButton).toHaveAttribute(
      'title',
      'Only administrators can bulk remove reported content.',
    )
  })

  it('confirms the selected action and supports cancelling it', () => {
    const { onActionChange, onConfirm } = renderToolbar({ action: 'dismiss' })

    expect(screen.getByText('Confirm dismissal for 2 selected items.')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /^confirm$/i }))
    fireEvent.click(screen.getByRole('button', { name: /^cancel$/i }))

    expect(onConfirm).toHaveBeenCalledWith('dismiss')
    expect(onActionChange).toHaveBeenCalledWith(null)
  })

  it('renders and updates the optional bulk removal reason', () => {
    const { onRemoveReasonChange } = renderToolbar({
      action: 'remove',
      removeReason: 'Duplicate referral spam.',
      showRemoveReason: true,
    })

    const reasonField = screen.getByLabelText('Bulk removal reason')
    expect(reasonField).toHaveValue('Duplicate referral spam.')

    fireEvent.change(reasonField, { target: { value: 'Repeated spam.' } })

    expect(onRemoveReasonChange).toHaveBeenCalledWith('Repeated spam.')
  })

  it('does not render the removal reason when the optional field is hidden', () => {
    renderToolbar({ action: 'remove' })

    expect(screen.queryByLabelText('Bulk removal reason')).not.toBeInTheDocument()
  })

  it('renders the message when provided', () => {
    renderToolbar({ message: 'This is a custom message' })

    expect(screen.getByText('This is a custom message')).toBeInTheDocument()
  })

  it('disables all buttons when disabled prop is true', () => {
    renderToolbar({ disabled: true, action: 'dismiss' })

    expect(screen.getByRole('button', { name: /dismiss/i })).toBeDisabled()
    expect(screen.getByRole('button', { name: /remove/i })).toBeDisabled()
    expect(screen.getByRole('button', { name: /clear/i })).toBeDisabled()
    expect(screen.getByRole('button', { name: /^confirm$/i })).toBeDisabled()
    expect(screen.getByRole('button', { name: /^cancel$/i })).toBeDisabled()
  })

  it('disables removal and hides remove confirmation when removableCount is 0 while keeping dismiss enabled', () => {
    renderToolbar({ selectedCount: 1, removableCount: 0, action: 'remove' })

    const removeButton = screen.getByRole('button', { name: /remove/i })
    expect(removeButton).toBeDisabled()
    expect(removeButton).toHaveAttribute('title', 'None of the selected items can be bulk removed.')
    expect(removeButton).toHaveAccessibleDescription(
      'None of the selected items can be bulk removed.',
    )
    expect(screen.getByText('None of the selected items can be bulk removed.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /dismiss/i })).toBeEnabled()
    expect(screen.queryByRole('button', { name: /^confirm$/i })).not.toBeInTheDocument()
  })

  it('shows only the administrator reason when canRemove is false and removableCount is 0', () => {
    renderToolbar({ canRemove: false, selectedCount: 1, removableCount: 0 })

    const removeButton = screen.getByRole('button', { name: /remove/i })
    expect(removeButton).toBeDisabled()
    expect(removeButton).toHaveAttribute(
      'title',
      'Only administrators can bulk remove reported content.',
    )
    expect(removeButton).not.toHaveAttribute('aria-describedby')
    expect(
      screen.queryByText('None of the selected items can be bulk removed.'),
    ).not.toBeInTheDocument()
  })

  it('uses removableCount for the removal confirmation copy', () => {
    renderToolbar({ selectedCount: 2, removableCount: 1, action: 'remove' })

    const removeButton = screen.getByRole('button', { name: /remove/i })
    expect(removeButton).not.toHaveAttribute('title')
    expect(removeButton).not.toHaveAttribute('aria-describedby')
    expect(
      screen.queryByText('None of the selected items can be bulk removed.'),
    ).not.toBeInTheDocument()
    expect(screen.getByText('2 items selected')).toBeInTheDocument()
    expect(screen.getByText('Confirm removal for 1 selected item.')).toBeInTheDocument()
  })
})
