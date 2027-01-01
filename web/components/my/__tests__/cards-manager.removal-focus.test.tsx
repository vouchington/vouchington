import '@/test-helpers/next-navigation.mock-support'
import { describe, it, expect, beforeEach } from 'vitest'
import { render, screen, fireEvent, act, within } from '@testing-library/react'
import { initialCards, makeCardsPage } from '@/test-helpers/cards-manager-test-data'
import {
  loadCardsManager,
  mockDelete,
  setUpCardsManagerTest,
} from '@/test-helpers/components/my/cards-manager.mock-support'

function press(button: HTMLElement) {
  act(() => button.focus())
  fireEvent.click(button)
}

async function openBoth() {
  const CardsManager = await loadCardsManager()
  render(<CardsManager initialData={makeCardsPage(initialCards)} />)
  const rows = screen.getAllByRole('listitem').map(row => within(row))
  for (const row of rows) {
    press(row.getByRole('button', { name: 'Remove' }))
    expect(row.getByRole('button', { name: 'Confirm' })).toHaveFocus()
  }
  return rows
}

describe('keyboard focus with two open card removal prompts', () => {
  beforeEach(setUpCardsManagerTest)

  it.each([
    [0, 1],
    [1, 0],
  ])('returns focus to each row when cancelling row %i then %i', async (first, second) => {
    const rows = await openBoth()
    for (const index of [first, second]) {
      const row = rows[index]!
      press(row.getByRole('button', { name: 'Cancel' }))
      expect(row.getByRole('button', { name: 'Edit' })).toHaveFocus()
    }
  })

  it('moves from a removed older prompt to the safe button in the next one', async () => {
    const deletion = Promise.withResolvers<void>()
    mockDelete.mockReturnValueOnce(deletion.promise)
    const rows = await openBoth()
    press(rows[0]!.getByRole('button', { name: 'Confirm' }))
    await act(async () => {
      deletion.resolve()
      await deletion.promise
    })
    expect(screen.getAllByRole('listitem')).toHaveLength(1)
    expect(rows[1]!.getByRole('button', { name: 'Cancel' })).toHaveFocus()
  })
})
