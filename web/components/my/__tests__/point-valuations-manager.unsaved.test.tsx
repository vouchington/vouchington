import '@/test-helpers/next-navigation.mock-support'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, screen } from '@testing-library/react'
import {
  initialPointValuationData,
  installPointValuationMockResponses,
} from '@/test-helpers/components/my/point-valuations-manager.mock-support'
import { asksThenStays, renderWithSiteLink } from '@/test-helpers/unsaved-changes'
// Imported after the mock helper so its vi.mock factories run first.
import { PointValuationsManager } from '../point-valuations-manager'

const openEdit = () => fireEvent.click(screen.getByRole('button', { name: /Edit/i }))
const typeNote = (value: string) =>
  fireEvent.change(screen.getAllByLabelText('Note')[0]!, { target: { value } })
const press = (name: RegExp) =>
  act(async () => {
    fireEvent.click(screen.getByRole('button', { name }))
  })

describe('PointValuationsManager unsaved edits', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    installPointValuationMockResponses()
  })

  it('asks before leaving an edited valuation, until it is cancelled or saved', async () => {
    renderWithSiteLink(<PointValuationsManager initialData={initialPointValuationData} />)
    openEdit()
    expect(asksThenStays()).toBe(false)

    typeNote('Transfer bonus')
    expect(asksThenStays()).toBe(true)
    await press(/^Cancel$/)
    expect(asksThenStays()).toBe(false)

    openEdit()
    typeNote('Transfer bonus')
    await press(/^Save$/)
    expect(asksThenStays()).toBe(false)
  })
})
