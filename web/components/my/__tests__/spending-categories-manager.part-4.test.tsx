import {
  initialCategories,
  makeInitialData,
  mockCreate,
  mockDelete,
  mockOnError,
  mockOnSuccess,
  resetSpendingCategoryApiMocks,
} from '@/test-helpers/components/my/spending-categories-manager.mock-support'

import { beforeEach, describe, expect, it } from 'vitest'

import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { ApiError } from '@vouchington/api-client'
import { SpendingCategoriesManager } from '../spending-categories-manager'

describe('SpendingCategoriesManager Integration Flow', () => {
  beforeEach(() => {
    resetSpendingCategoryApiMocks()
  })

  it('supports deleting a spending category with confirmation', async () => {
    render(<SpendingCategoriesManager initialData={makeInitialData()} />)

    const removeButton = screen.getByRole('button', { name: /Remove/i })
    fireEvent.click(removeButton)

    // Should show confirmation buttons
    expect(screen.getByText('Remove?')).toBeInTheDocument()
    const cancelButton = screen.getByRole('button', { name: /Cancel/i })

    // Test cancelling delete
    fireEvent.click(cancelButton)
    expect(screen.queryByText('Remove?')).not.toBeInTheDocument()

    // Click Remove again, then Confirm
    fireEvent.click(screen.getByRole('button', { name: /Remove/i }))
    const confirmButtonNew = screen.getByRole('button', { name: /Confirm/i })

    await act(async () => {
      fireEvent.click(confirmButtonNew)
    })

    await waitFor(() => {
      expect(mockDelete).toHaveBeenCalledWith('sc-1')
      expect(mockOnSuccess).toHaveBeenCalledWith('Spending category removed')
      expect(screen.queryByText('Coffee')).not.toBeInTheDocument()
    })
  })

  it('handles API error when adding a spending category', async () => {
    mockCreate.mockRejectedValueOnce(new ApiError('Failed to create category', 400))
    render(<SpendingCategoriesManager initialData={makeInitialData()} />)

    const autocompleteInput = screen.getByTestId('mock-topic-autocomplete-input')
    fireEvent.change(autocompleteInput, { target: { value: 'cat-2' } })

    const amountInput = screen.getByLabelText('Amount')
    fireEvent.change(amountInput, { target: { value: '200' } })

    const submitAddButton = screen.getByRole('button', { name: /^Add$/ })
    await act(async () => {
      fireEvent.click(submitAddButton)
    })

    await waitFor(() => {
      expect(mockOnError).toHaveBeenCalledWith(
        expect.any(ApiError),
        expect.objectContaining({ fallback: 'Failed to add spending category' }),
      )
    })
  })

  it('validates no category selected when form is submitted without autocomplete value', () => {
    const { container } = render(<SpendingCategoriesManager initialData={makeInitialData()} />)
    const form = container.querySelector('form')!
    fireEvent.submit(form)
    expect(mockOnError).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({ fallback: 'Please select a spending category' }),
    )
  })

  it('skips a read-only entry when it moves the focus after a removal', async () => {
    const category = initialCategories[0]!
    const shared = {
      ...category,
      id: 'shared',
      owner_type: 'household' as const,
      can_manage: false,
    }
    render(
      <SpendingCategoriesManager
        initialData={makeInitialData([category, shared, { ...category, id: 'last' }])}
      />,
    )
    fireEvent.click(screen.getAllByRole('button', { name: /Remove/i })[0]!)
    const confirm = screen.getByRole('button', { name: /Confirm/i })
    confirm.focus()
    await act(async () => {
      fireEvent.click(confirm)
    })
    expect(screen.getByRole('button', { name: /Edit/i })).toHaveFocus()
  })
})
