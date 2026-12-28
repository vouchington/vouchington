import {
  initialCategories,
  makeInitialData,
  mockCreate,
  mockOnError,
  mockUpdate,
  resetSpendingCategoryApiMocks,
} from '@/test-helpers/components/my/spending-categories-manager.mock-support'

import { beforeEach, describe, expect, it } from 'vitest'

import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { SpendingCategoriesManager } from '../spending-categories-manager'

describe('SpendingCategoriesManager Integration Flow', () => {
  beforeEach(() => {
    resetSpendingCategoryApiMocks()
  })

  it('renders member-only household categories as read only', () => {
    const category = initialCategories[0]!
    render(
      <SpendingCategoriesManager
        initialData={makeInitialData([{ ...category, owner_type: 'household', can_manage: false }])}
      />,
    )
    expect(document.querySelector('[data-pw="spending-category-read-only"]')).toBeInTheDocument()
    expect(
      document.querySelector('[data-pw="spending-category-edit-button"]'),
    ).not.toBeInTheDocument()
  })

  it('renders initial spending categories list correctly', () => {
    render(<SpendingCategoriesManager initialData={makeInitialData()} />)

    expect(screen.getByText('Coffee')).toBeInTheDocument()
    expect(screen.getByText('$150.00 / Monthly')).toBeInTheDocument()
    expect(screen.getByText('Initial coffee expense')).toBeInTheDocument()
  })

  it('always shows the add form and validates inputs', async () => {
    render(<SpendingCategoriesManager initialData={makeInitialData()} />)

    // Form should always be visible
    expect(screen.getByText('Add a spending category')).toBeInTheDocument()

    const submitAddButton = screen.getByRole('button', { name: /^Add$/ })
    expect(submitAddButton).toBeDisabled()

    // Fill in category id to enable the button
    const autocompleteInput = screen.getByTestId('mock-topic-autocomplete-input')
    fireEvent.change(autocompleteInput, { target: { value: 'cat-2' } })

    fireEvent.click(submitAddButton)
    expect(mockOnError).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({ fallback: 'Please enter a valid amount' }),
    )

    const amountInput = screen.getByLabelText('Amount')
    fireEvent.change(amountInput, { target: { value: '-10' } })
    fireEvent.click(submitAddButton)
    expect(mockOnError).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({ fallback: 'Please enter a valid amount' }),
    )
  })

  it('locks the add form while a slow save runs, and keeps the draft when it fails', async () => {
    const save = Promise.withResolvers<never>()
    mockCreate.mockReturnValueOnce(save.promise)
    render(<SpendingCategoriesManager initialData={makeInitialData()} />)
    const topic = screen.getByTestId('mock-topic-autocomplete-input')
    fireEvent.change(topic, { target: { value: 'cat-2' } })
    const value = screen.getByLabelText('Amount')
    fireEvent.change(value, { target: { value: '200' } })
    fireEvent.click(screen.getByRole('button', { name: /^Add$/ }))

    await waitFor(() => expect(value).toBeDisabled())
    expect(topic).toBeDisabled()
    expect(screen.getByLabelText('Note (optional)')).toBeDisabled()
    save.reject(new Error('Network error'))
    await waitFor(() => expect(value).toBeEnabled())
    expect(value).toHaveValue('200')
  })

  it('locks the edit form while a slow save runs, and keeps the draft when it fails', async () => {
    const save = Promise.withResolvers<never>()
    mockUpdate.mockReturnValueOnce(save.promise)
    render(<SpendingCategoriesManager initialData={makeInitialData()} />)
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }))
    const note = screen.getByLabelText('Note')
    fireEvent.change(note, { target: { value: 'Slow note' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))

    await waitFor(() => expect(note).toBeDisabled())
    expect(screen.getAllByLabelText('Amount')[0]).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled()
    save.reject(new Error('Network error'))
    await waitFor(() => expect(note).toBeEnabled())
    expect(note).toHaveValue('Slow note')
  })
})
