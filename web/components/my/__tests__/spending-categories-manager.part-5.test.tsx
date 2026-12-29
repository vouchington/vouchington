import {
  initialCategories,
  makeInitialData,
  mockDelete,
  mockOnError,
  mockUpdate,
  resetSpendingCategoryApiMocks,
} from '@/test-helpers/components/my/spending-categories-manager.mock-support'

import { beforeEach, describe, expect, it } from 'vitest'

import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { ApiError } from '@vouchington/api-client'
import { SpendingCategoriesManager } from '../spending-categories-manager'

describe('SpendingCategoriesManager Integration Flow', () => {
  beforeEach(() => {
    resetSpendingCategoryApiMocks()
  })

  it('keeps edits available to copy when the category was deleted', async () => {
    const error = new ApiError('Row not found', 404)
    mockUpdate.mockRejectedValueOnce(error)
    render(<SpendingCategoriesManager initialData={makeInitialData()} />)
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }))
    fireEvent.change(screen.getAllByLabelText('Amount')[0]!, { target: { value: '180' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))

    await waitFor(() => {
      expect(mockOnError).toHaveBeenCalledWith(
        error,
        expect.objectContaining({
          fallback: 'This entry is no longer available. Copy your changes before reloading.',
          useServerMessage: false,
        }),
      )
    })
    expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled()
    expect(screen.getAllByLabelText('Amount')[0]!).toHaveValue('180')
  })

  it('closes edit mode without calling update API if no fields are changed', async () => {
    render(<SpendingCategoriesManager initialData={makeInitialData()} />)

    const editButton = screen.getByRole('button', { name: /Edit/i })
    fireEvent.click(editButton)

    const saveButton = screen.getByRole('button', { name: /Save/i })
    fireEvent.click(saveButton)

    expect(mockUpdate).not.toHaveBeenCalled()
    // Edit form is gone; only the add form's Amount input remains
    expect(screen.getAllByLabelText('Amount')).toHaveLength(1)
  })

  it('handles API error when updating a spending category', async () => {
    mockUpdate.mockRejectedValueOnce(new ApiError('Failed to update category', 400))
    render(<SpendingCategoriesManager initialData={makeInitialData()} />)

    const editButton = screen.getByRole('button', { name: /Edit/i })
    fireEvent.click(editButton)

    const amountInput = screen.getAllByLabelText('Amount')[0]!
    fireEvent.change(amountInput, { target: { value: '180' } })

    const saveButton = screen.getByRole('button', { name: /Save/i })
    await act(async () => {
      fireEvent.click(saveButton)
    })

    await waitFor(() => {
      expect(mockOnError).toHaveBeenCalledWith(
        expect.any(ApiError),
        expect.objectContaining({ fallback: 'Failed to update spending category' }),
      )
    })
  })

  it('handles API error when deleting a spending category', async () => {
    mockDelete.mockRejectedValueOnce(new ApiError('Failed to delete category', 400))
    render(<SpendingCategoriesManager initialData={makeInitialData()} />)

    fireEvent.click(screen.getByRole('button', { name: /Remove/i }))
    const confirmButton = screen.getByRole('button', { name: /Confirm/i })

    await act(async () => {
      fireEvent.click(confirmButton)
    })

    await waitFor(() => {
      expect(mockOnError).toHaveBeenCalledWith(
        expect.any(ApiError),
        expect.objectContaining({ fallback: 'Failed to remove spending category' }),
      )
    })
  })

  it('keeps the category draft of a failed save and the draft of the row opened meanwhile', async () => {
    const save = Promise.withResolvers<never>()
    mockUpdate.mockReturnValueOnce(save.promise)
    const tea = {
      ...initialCategories[0]!,
      id: 'sc-2',
      spending_category: { id: 'cat-2', name: 'Tea', slug: 'tea' },
    }
    render(<SpendingCategoriesManager initialData={makeInitialData([...initialCategories, tea])} />)
    const [first, second] = screen.getAllByRole('listitem').map(row => within(row))
    const press = (row: typeof first, name: string) =>
      fireEvent.click(row!.getByRole('button', { name }))
    const type = (row: typeof first, value: string) =>
      fireEvent.change(row!.getByLabelText('Note'), { target: { value } })

    press(first, 'Edit')
    type(first, 'First draft')
    press(first, 'Save')
    await waitFor(() => expect(mockUpdate).toHaveBeenCalledOnce())
    press(second, 'Edit')
    type(second, 'Second draft')
    await act(async () => save.reject(new Error('Network error')))

    expect(second!.getByLabelText('Note')).toHaveValue('Second draft')
    press(first, 'Edit')
    expect(first!.getByLabelText('Note')).toHaveValue('First draft')
    press(second, 'Edit')
    expect(second!.getByLabelText('Note')).toHaveValue('Second draft')

    press(second, 'Cancel')
    press(second, 'Edit')
    expect(second!.getByLabelText('Note')).not.toHaveValue('Second draft')
  })
})
