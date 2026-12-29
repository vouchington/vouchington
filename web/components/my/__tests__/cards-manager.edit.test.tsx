import '@/test-helpers/next-navigation.mock-support'
import { describe, it, expect, beforeEach } from 'vitest'
import { ApiError } from '@vouchington/api-client'

import { render, screen, fireEvent, waitFor, act, within } from '@testing-library/react'

import { initialCards, makeCardsPage } from '@/test-helpers/cards-manager-test-data'
import {
  loadCardsManager,
  mockUpdate,
  setUpCardsManagerTest,
  toastMock,
} from '@/test-helpers/components/my/cards-manager.mock-support'

describe('CardsManager editing cards', () => {
  beforeEach(setUpCardsManagerTest)

  it('supports editing card properties', async () => {
    const CardsManager = await loadCardsManager()
    render(<CardsManager initialData={makeCardsPage(initialCards)} />)

    // Edit the first card
    const editButtons = screen.getAllByRole('button', { name: /Edit/i })
    fireEvent.click(editButtons[0]!)

    // Verify fields
    const limitInput = screen.getByLabelText('Credit limit')
    expect(limitInput).toHaveValue('10000')

    fireEvent.change(limitInput, { target: { value: '-500' } })
    const saveButton = screen.getByRole('button', { name: /Save/i })
    fireEvent.click(saveButton)
    expect(toastMock.error).toHaveBeenCalledWith('Credit limit must be a non-negative number')

    // Test editing dates and limit
    fireEvent.change(limitInput, { target: { value: '12000' } })

    const closedInput = screen.getByLabelText('Closed on')
    fireEvent.change(closedInput, { target: { value: '2025-01-01' } })

    const bonusInput = screen.getByLabelText('Sign-up bonus received on')
    fireEvent.change(bonusInput, { target: { value: '2023-04-01' } })

    const noteInput = screen.getByLabelText('Note')
    fireEvent.change(noteInput, { target: { value: 'Updated Note' } })

    await act(async () => {
      fireEvent.click(saveButton)
    })

    await waitFor(() => {
      expect(mockUpdate).toHaveBeenCalledWith('card-owner-1', {
        credit_limit: { amount: 1_200_000, currency: 'usd' },
        closed_on: '2025-01-01',
        received_sign_up_bonus_on: '2023-04-01',
        note: 'Updated Note',
      })
      expect(toastMock.success).toHaveBeenCalledWith('Card updated')
      expect(screen.getByText('Limit: $12,000.00')).toBeInTheDocument()
      expect(screen.getByText('Closed: 2025-01-01')).toBeInTheDocument()
      expect(screen.getByText('Bonus: 2023-04-01')).toBeInTheDocument()
      expect(screen.getByText('Updated Note')).toBeInTheDocument()
    })
  })

  it('clears an incompatible credit-limit draft when switching to JPY', async () => {
    const CardsManager = await loadCardsManager()
    render(<CardsManager initialData={makeCardsPage(initialCards)} />)
    fireEvent.click(screen.getAllByRole('button', { name: /Edit/i })[0]!)
    const limitInput = screen.getByLabelText('Credit limit') as HTMLInputElement
    fireEvent.change(limitInput, { target: { value: '12.00' } })
    const currencySelect = document.querySelector<HTMLSelectElement>('#limit-currency-card-owner-1')
    expect(currencySelect).not.toBeNull()

    fireEvent.change(currencySelect!, { target: { value: 'jpy' } })

    expect(limitInput).toHaveAttribute('inputmode', 'decimal')
    expect(limitInput.value).toBe('')
  })

  it('supports toggling authorized user flag', async () => {
    const CardsManager = await loadCardsManager()
    render(<CardsManager initialData={makeCardsPage(initialCards)} />)

    // Edit the second card (which starts as authorized user)
    const editButtons = screen.getAllByRole('button', { name: /Edit/i })
    fireEvent.click(editButtons[1]!)

    const authCheckbox = screen.getByTestId('mock-checkbox')
    expect(authCheckbox).toBeChecked()

    // Select input for "authorized user of" should be visible
    expect(screen.getByLabelText('Authorized user of')).toBeInTheDocument()

    fireEvent.click(authCheckbox)
    expect(authCheckbox).not.toBeChecked()
    expect(screen.queryByLabelText('Authorized user of')).not.toBeInTheDocument()

    const saveButton = screen.getByRole('button', { name: /Save/i })

    mockUpdate.mockResolvedValueOnce({
      card: {
        ...initialCards[1]!,
        is_authorized_user: false,
        authorized_user_of_card_id: null,
      },
    })

    await act(async () => {
      fireEvent.click(saveButton)
    })

    await waitFor(() => {
      expect(mockUpdate).toHaveBeenCalledWith('card-owner-2', {
        is_authorized_user: false,
        authorized_user_of_card_id: null,
      })
      expect(screen.queryByText('Auth user of: Chase Sapphire Preferred')).not.toBeInTheDocument()
    })
  })

  it('allows selecting authorized user eligibility cards', async () => {
    const CardsManager = await loadCardsManager()
    render(<CardsManager initialData={makeCardsPage(initialCards)} />)

    // Edit the first card (starts as NOT authorized user)
    const editButtons = screen.getAllByRole('button', { name: /Edit/i })
    fireEvent.click(editButtons[0]!)

    const authCheckbox = screen.getByTestId('mock-checkbox')
    fireEvent.click(authCheckbox)

    const authSelect = screen.getByLabelText('Authorized user of')
    fireEvent.change(authSelect, { target: { value: 'card-owner-2' } })

    const saveButton = screen.getByRole('button', { name: /Save/i })
    mockUpdate.mockResolvedValueOnce({
      card: {
        ...initialCards[0]!,
        is_authorized_user: true,
        authorized_user_of_card_id: 'card-owner-2',
      },
    })

    await act(async () => {
      fireEvent.click(saveButton)
    })

    await waitFor(() => {
      expect(mockUpdate).toHaveBeenCalledWith('card-owner-1', {
        is_authorized_user: true,
        authorized_user_of_card_id: 'card-owner-2',
      })
      expect(screen.getByText('Auth user of: Chase Freedom Flex')).toBeInTheDocument()
    })
  })

  it.each([
    {
      reason: 'a network failure',
      error: new Error('Network error'),
      message: 'Failed to update card',
    },
    {
      reason: 'deletion in another tab',
      error: new ApiError('Card not found', 404),
      message: 'This entry is no longer available. Copy your changes before reloading.',
    },
  ])('preserves the card draft and explains $reason', async ({ error, message }) => {
    mockUpdate.mockRejectedValueOnce(error)
    const CardsManager = await loadCardsManager()
    render(<CardsManager initialData={makeCardsPage(initialCards)} />)

    const editButtons = screen.getAllByRole('button', { name: /Edit/i })
    fireEvent.click(editButtons[0]!)

    const limitInput = screen.getByLabelText('Credit limit')
    fireEvent.change(limitInput, { target: { value: '15000' } })

    const saveButton = screen.getByRole('button', { name: /Save/i })
    await act(async () => {
      fireEvent.click(saveButton)
    })

    await waitFor(() => {
      expect(toastMock.error).toHaveBeenCalledWith(message)
    })
    expect(screen.getByLabelText('Credit limit')).toHaveValue('15000')
    expect(screen.getByRole('button', { name: /Save/i })).toBeInTheDocument()
  })

  it('locks the edit form while a slow save runs, and keeps the draft when it fails', async () => {
    const save = Promise.withResolvers<never>()
    mockUpdate.mockReturnValueOnce(save.promise)
    const CardsManager = await loadCardsManager()
    render(<CardsManager initialData={makeCardsPage(initialCards)} />)
    fireEvent.click(screen.getAllByRole('button', { name: 'Edit' })[1]!)
    const note = screen.getByLabelText('Note')
    fireEvent.change(note, { target: { value: 'Slow note' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))

    await waitFor(() => expect(note).toBeDisabled())
    expect(screen.getByLabelText('Credit limit')).toBeDisabled()
    expect(screen.getByLabelText('Authorized user of')).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled()
    save.reject(new Error('Network error'))
    await waitFor(() => expect(note).toBeEnabled())
    expect(note).toHaveValue('Slow note')
  })

  it('keeps the card draft of a failed save and the draft of the row opened meanwhile', async () => {
    const save = Promise.withResolvers<never>()
    mockUpdate.mockReturnValueOnce(save.promise)
    const CardsManager = await loadCardsManager()
    render(<CardsManager initialData={makeCardsPage(initialCards)} />)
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

  it('drops a removed card from the draft of a row that is closed', async () => {
    const third = {
      ...initialCards[0]!,
      id: 'card-owner-3',
      card: { id: 'c-3', name: 'Amex Gold', slug: 'amex-gold' },
    }
    const CardsManager = await loadCardsManager()
    render(<CardsManager initialData={makeCardsPage([...initialCards, third])} />)
    const [primary, authorized, other] = screen.getAllByRole('listitem').map(row => within(row))

    fireEvent.click(authorized!.getByRole('button', { name: 'Edit' }))
    fireEvent.click(other!.getByRole('button', { name: 'Edit' }))
    fireEvent.click(primary!.getByRole('button', { name: 'Remove' }))
    await act(async () => {
      fireEvent.click(primary!.getByRole('button', { name: 'Confirm' }))
    })
    fireEvent.click(authorized!.getByRole('button', { name: 'Edit' }))

    await act(async () => {
      fireEvent.click(authorized!.getByRole('button', { name: 'Save' }))
    })

    expect(mockUpdate).not.toHaveBeenCalled()
  })
})
