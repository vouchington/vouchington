import '@/test-helpers/next-navigation.mock-support'
import {
  makeInitialData,
  resetSpendingCategoryApiMocks,
} from '@/test-helpers/components/my/spending-categories-manager.mock-support'

import { beforeEach, describe, expect, it } from 'vitest'
import { act, fireEvent, screen } from '@testing-library/react'
import { asksThenStays, renderWithSiteLink } from '@/test-helpers/unsaved-changes'
import { SpendingCategoriesManager } from '../spending-categories-manager'

const openEdit = () => fireEvent.click(screen.getByRole('button', { name: /Edit/i }))
const typeNote = (value: string) =>
  fireEvent.change(screen.getAllByLabelText('Note')[0]!, { target: { value } })
const press = (name: RegExp) =>
  act(async () => {
    fireEvent.click(screen.getByRole('button', { name }))
  })

describe('SpendingCategoriesManager unsaved edits', () => {
  beforeEach(() => {
    resetSpendingCategoryApiMocks()
  })

  it('asks before leaving an edited category, until it is cancelled or saved', async () => {
    renderWithSiteLink(<SpendingCategoriesManager initialData={makeInitialData()} />)
    openEdit()
    expect(asksThenStays()).toBe(false)

    typeNote('Groceries went up')
    expect(asksThenStays()).toBe(true)
    await press(/^Cancel$/)
    expect(asksThenStays()).toBe(false)

    openEdit()
    typeNote('Groceries went up')
    await press(/^Save$/)
    expect(asksThenStays()).toBe(false)
  })
})
