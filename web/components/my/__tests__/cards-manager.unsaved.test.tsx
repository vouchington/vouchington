import '@/test-helpers/next-navigation.mock-support'
import { act, fireEvent, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import { initialCards, makeCardsPage } from '@/test-helpers/cards-manager-test-data'
import {
  loadCardsManager,
  setUpCardsManagerTest,
} from '@/test-helpers/components/my/cards-manager.mock-support'
import { asksThenStays, renderWithSiteLink, typeInto } from '@/test-helpers/unsaved-changes'

describe('CardsManager unsaved edits', () => {
  beforeEach(setUpCardsManagerTest)

  it.each(['Note', 'Credit limit'])('asks before leaving an edited %s', async label => {
    const CardsManager = await loadCardsManager()
    renderWithSiteLink(<CardsManager initialData={makeCardsPage(initialCards)} />)
    fireEvent.click(screen.getAllByRole('button', { name: /Edit/i })[0]!)
    expect(asksThenStays()).toBe(false)
    const saved = screen.getByLabelText<HTMLInputElement>(label).value

    typeInto(label, '123')
    expect(asksThenStays()).toBe(true)

    typeInto(label, saved)
    await act(async () => {})
    expect(asksThenStays()).toBe(false)

    typeInto(label, '123')
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    })
    expect(asksThenStays()).toBe(false)
  })

  it('still asks while another row is open over an edited draft', async () => {
    const CardsManager = await loadCardsManager()
    renderWithSiteLink(<CardsManager initialData={makeCardsPage(initialCards)} />)
    fireEvent.click(screen.getAllByRole('button', { name: /Edit/i })[0]!)
    typeInto('Note', 'Ask about the fee')

    await act(async () => {
      fireEvent.click(screen.getAllByRole('button', { name: /Edit/i })[0]!)
    })

    expect(screen.getByLabelText('Note')).not.toHaveValue('Ask about the fee')
    expect(asksThenStays()).toBe(true)
  })
})
