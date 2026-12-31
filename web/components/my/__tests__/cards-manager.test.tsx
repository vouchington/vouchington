import '@/test-helpers/next-navigation.mock-support'
import { describe, it, expect, beforeEach } from 'vitest'

import { render, screen, fireEvent, waitFor, act, within } from '@testing-library/react'

import { initialCards, makeCardsPage } from '@/test-helpers/cards-manager-test-data'
import {
  loadCardsManager,
  mockCreate,
  mockDelete,
  setUpCardsManagerTest,
  toastMock,
} from '@/test-helpers/components/my/cards-manager.mock-support'

describe('CardsManager adding and removing cards', () => {
  beforeEach(setUpCardsManagerTest)

  it('renders initial cards list correctly', async () => {
    const CardsManager = await loadCardsManager()
    render(<CardsManager initialData={makeCardsPage(initialCards)} />)

    expect(screen.getByText('Chase Sapphire Preferred')).toBeInTheDocument()
    expect(screen.getByText('Opened: 2023-01-01')).toBeInTheDocument()
    expect(screen.getByText('Limit: $10,000.00')).toBeInTheDocument()
    expect(screen.getByText('My Chase Sapphire Card')).toBeInTheDocument()

    expect(screen.getByText('Chase Freedom Flex')).toBeInTheDocument()
    expect(screen.getByText('Auth user of: Chase Sapphire Preferred')).toBeInTheDocument()
  })

  it('shows the add form heading on initial render without clicking any button', async () => {
    const CardsManager = await loadCardsManager()
    render(<CardsManager initialData={makeCardsPage(initialCards)} />)
    expect(screen.getByText('Add a card')).toBeInTheDocument()
  })

  it('successfully creates a new card via autocomplete selection', async () => {
    const CardsManager = await loadCardsManager()
    render(<CardsManager initialData={makeCardsPage(initialCards)} />)

    const autocompleteInput = screen.getByTestId('mock-topic-autocomplete-input')
    await act(async () => {
      fireEvent.change(autocompleteInput, { target: { value: 'c-3' } })
    })

    await waitFor(() => {
      expect(mockCreate).toHaveBeenCalledWith({ card_topic_id: 'c-3' }, expect.any(String))
      expect(toastMock.success).toHaveBeenCalledWith('Card added')
      expect(screen.getByText('Amex Gold')).toBeInTheDocument()
    })
  })

  it('form submit invokes onAdd and covers the loading-free path', async () => {
    const CardsManager = await loadCardsManager()
    const { container } = render(<CardsManager initialData={makeCardsPage(initialCards)} />)
    const form = container.querySelector('form')!
    fireEvent.submit(form)
    // newCardId is null so handleAdd is not called, but the onAdd callback and form onSubmit execute
    expect(mockCreate).not.toHaveBeenCalled()
  })

  it('handles API error when adding a card', async () => {
    mockCreate.mockRejectedValueOnce(new Error('Network error'))
    const CardsManager = await loadCardsManager()
    render(<CardsManager initialData={makeCardsPage(initialCards)} />)

    const autocompleteInput = screen.getByTestId('mock-topic-autocomplete-input')
    await act(async () => {
      fireEvent.change(autocompleteInput, { target: { value: 'c-3' } })
    })

    await waitFor(() => {
      expect(toastMock.error).toHaveBeenCalledWith('Failed to add card')
    })
    expect(screen.getByTestId('mock-topic-autocomplete-input')).toHaveValue('c-3')
  })

  it('supports deleting a card with confirmation', async () => {
    const CardsManager = await loadCardsManager()
    render(<CardsManager initialData={makeCardsPage(initialCards)} />)

    const removeButtons = screen.getAllByRole('button', { name: /Remove/i })
    fireEvent.click(removeButtons[0]!)

    // Confirm prompt should be visible
    expect(screen.getByText('Remove card?')).toBeInTheDocument()

    const cancelButton = screen.getByRole('button', { name: /Cancel/i })
    fireEvent.click(cancelButton)
    expect(screen.queryByText('Remove card?')).not.toBeInTheDocument()

    // Confirm deletion actually deletes
    fireEvent.click(screen.getAllByRole('button', { name: /Remove/i })[0]!)
    const confirmButton = screen.getByRole('button', { name: /Confirm/i })
    await act(async () => {
      fireEvent.click(confirmButton)
    })

    await waitFor(() => {
      expect(mockDelete).toHaveBeenCalledWith('card-owner-1')
      expect(toastMock.success).toHaveBeenCalledWith('Card removed')
      expect(screen.queryByText('Chase Sapphire Preferred')).not.toBeInTheDocument()
    })
  })

  it('keeps the next removal prompt open when the first deletion finishes', async () => {
    const deletion = Promise.withResolvers<void>()
    mockDelete.mockReturnValueOnce(deletion.promise)
    const CardsManager = await loadCardsManager()
    render(<CardsManager initialData={makeCardsPage(initialCards)} />)
    const remove = screen.getAllByRole('button', { name: 'Remove' })
    fireEvent.click(remove[0]!)
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }))
    await waitFor(() => expect(mockDelete).toHaveBeenCalledOnce())
    expect(screen.getByRole('button', { name: 'Confirm', busy: true })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled()
    fireEvent.click(remove[1]!)
    expect(screen.getByRole('button', { name: 'Confirm', busy: true })).toBeDisabled()
    expect(screen.getAllByRole('button', { name: 'Cancel' })).toHaveLength(2)
    await act(async () => {
      deletion.resolve()
      await deletion.promise
    })
    expect(screen.queryByText('Chase Sapphire Preferred')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Confirm' })).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.getByText('Chase Freedom Flex')).toBeVisible()
    expect(mockDelete).toHaveBeenCalledOnce()
  })

  it('keeps a failed removal available after cancelling another card’s prompt', async () => {
    const deletion = Promise.withResolvers<void>()
    mockDelete.mockReturnValueOnce(deletion.promise)
    const CardsManager = await loadCardsManager()
    render(<CardsManager initialData={makeCardsPage(initialCards)} />)
    const rows = screen.getAllByRole('listitem')
    const first = within(rows[0]!)
    const second = within(rows[1]!)
    fireEvent.click(first.getByRole('button', { name: 'Remove' }))
    fireEvent.click(first.getByRole('button', { name: 'Confirm' }))
    await waitFor(() => expect(mockDelete).toHaveBeenCalledOnce())
    fireEvent.click(second.getByRole('button', { name: 'Remove' }))
    expect(first.getByRole('button', { name: 'Confirm', busy: true })).toBeDisabled()
    expect(first.getByRole('button', { name: 'Cancel' })).toBeDisabled()
    fireEvent.click(second.getByRole('button', { name: 'Cancel' }))
    expect(first.getByRole('button', { name: 'Cancel' })).toBeDisabled()
    deletion.reject(new Error('Network error'))
    await waitFor(() => expect(first.getByRole('button', { name: 'Confirm' })).toBeEnabled())
    fireEvent.click(first.getByRole('button', { name: 'Cancel' }))
    expect(first.getByRole('button', { name: 'Remove' })).toBeEnabled()
    expect(second.getByRole('button', { name: 'Remove' })).toBeEnabled()
  })

  it('handles API error when deleting a card', async () => {
    mockDelete.mockRejectedValueOnce(new Error('Network error'))
    const CardsManager = await loadCardsManager()
    render(<CardsManager initialData={makeCardsPage(initialCards)} />)

    const removeButtons = screen.getAllByRole('button', { name: /Remove/i })
    fireEvent.click(removeButtons[0]!)

    const confirmButton = screen.getByRole('button', { name: /Confirm/i })
    await act(async () => {
      fireEvent.click(confirmButton)
    })

    await waitFor(() => {
      expect(toastMock.error).toHaveBeenCalledWith('Failed to remove card')
    })
    expect(screen.getByText('Chase Sapphire Preferred')).toBeInTheDocument()
    expect(screen.getByText('Remove card?')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Confirm' })).toBeEnabled()
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByText('Remove card?')).not.toBeInTheDocument()
  })
})
