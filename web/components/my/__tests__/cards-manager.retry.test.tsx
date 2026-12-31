import '@/test-helpers/next-navigation.mock-support'
import { beforeEach, describe, expect, it } from 'vitest'
import { ApiError } from '@vouchington/api-client'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { initialCards, makeCardsPage } from '@/test-helpers/cards-manager-test-data'
import {
  loadCardsManager,
  mockUpdate,
  setUpCardsManagerTest,
} from '@/test-helpers/components/my/cards-manager.mock-support'

describe('Card edit retries', () => {
  beforeEach(setUpCardsManagerTest)

  async function tryNote(error: Error) {
    const CardsManager = await loadCardsManager()
    render(<CardsManager initialData={makeCardsPage(initialCards)} />)
    mockUpdate.mockRejectedValueOnce(error)
    fireEvent.click(screen.getAllByRole('button', { name: 'Edit' })[0]!)
    const note = screen.getByLabelText('Note')
    fireEvent.change(note, { target: { value: 'Unwanted' } })
    await save()
    expect(note).toHaveValue('Unwanted')
    return note
  }

  async function save() {
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    })
  }

  it.each([new ApiError('Timeout', 504), new Error('Network failed')])(
    'resends only the restored note after %s',
    async error => {
      const note = await tryNote(error)
      const original = initialCards[0]!
      fireEvent.change(note, { target: { value: original.note } })
      mockUpdate.mockResolvedValueOnce({ card: { ...original, opened_on: '2024-01-01' } })
      await save()
      expect(mockUpdate).toHaveBeenLastCalledWith(original.id, { note: original.note })
      expect(screen.getByText('Opened: 2024-01-01')).toBeVisible()
      fireEvent.click(screen.getAllByRole('button', { name: 'Edit' })[0]!)
      await save()
      expect(mockUpdate).toHaveBeenCalledTimes(2)
    },
  )

  it('keeps an unchanged save local after a definite refusal', async () => {
    const note = await tryNote(new ApiError('Refused', 422))
    fireEvent.change(note, { target: { value: initialCards[0]!.note } })
    await save()
    expect(mockUpdate).toHaveBeenCalledOnce()
    expect(note).not.toBeInTheDocument()
  })

  it('retries the latest draft, even if the attempt before it was rejected', async () => {
    const note = await tryNote(new ApiError('Timeout', 408))
    mockUpdate.mockRejectedValueOnce(new ApiError('Rejected', 422))
    await save()
    fireEvent.change(note, { target: { value: 'Corrected' } })
    mockUpdate.mockResolvedValueOnce({ card: { ...initialCards[0]!, note: 'Corrected' } })
    await save()
    expect(mockUpdate).toHaveBeenLastCalledWith(initialCards[0]!.id, { note: 'Corrected' })
    expect(screen.getByText('Corrected')).toBeVisible()
  })
})
