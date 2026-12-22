import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { List } from '@/types/api-responses'

const { createList, updateList, onError } = vi.hoisted(() => ({
  createList: vi.fn<VitestLooseMock>(),
  updateList: vi.fn<VitestLooseMock>(),
  onError: vi.fn<VitestLooseMock>(),
}))

vi.mock(import('@/lib/api/client/lists'), () => ({ createList, updateList }))
vi.mock(import('@/lib/on-error'), () => ({
  default: onError,
  onSuccess: vi.fn<VitestLooseMock>(),
}))

import ListFormDialog from '../list-form-dialog'

const list: List = {
  __entity_type: 'list',
  id: 'list-1',
  owner_user_id: 'user-1',
  name: 'Reading',
  description: 'For the weekend',
  visibility: 'public',
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
  removed_at: null,
}

/** Resolves with the saved list, or never if the save fails. */
function renderDialog(existing?: List) {
  const { promise, resolve: handleSaved } = Promise.withResolvers<List>()
  render(
    <ListFormDialog
      list={existing}
      onClose={vi.fn<VitestLooseMock>()}
      onSaved={handleSaved}
    />,
  )
  return promise
}

const nameField = () => screen.getByRole('textbox', { name: 'Name' })

describe('ListFormDialog', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('creates a list that only its owner can see unless they choose otherwise', async () => {
    createList.mockResolvedValue({ list })
    const saved = renderDialog()
    expect(nameField()).toHaveAttribute('maxlength', '255')
    expect(screen.getByRole('button', { name: 'Create list' })).toBeDisabled()

    fireEvent.change(nameField(), { target: { value: '  Reading ' } })
    fireEvent.click(screen.getByRole('button', { name: 'Create list' }))

    await expect(saved).resolves.toStrictEqual(list)
    expect(createList).toHaveBeenCalledWith({
      name: 'Reading',
      description: null,
      visibility: 'private',
    })
  })

  it('starts an edit from the saved values and clears an emptied description', async () => {
    updateList.mockResolvedValue({ list })
    const saved = renderDialog(list)
    expect(nameField()).toHaveValue('Reading')
    expect(screen.getByRole('radio', { name: 'Everyone, including search engines' })).toBeChecked()

    fireEvent.change(screen.getByRole('textbox', { name: 'Description (optional)' }), {
      target: { value: '' },
    })
    fireEvent.click(screen.getByRole('radio', { name: 'Anyone with the link' }))
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))

    await saved
    expect(updateList).toHaveBeenCalledWith('list-1', {
      name: 'Reading',
      description: null,
      visibility: 'unlisted',
    })
  })

  it('keeps the form and its text when the save fails', async () => {
    createList.mockRejectedValue(new Error('boom'))
    void renderDialog()

    fireEvent.change(nameField(), { target: { value: 'Reading' } })
    fireEvent.click(screen.getByRole('button', { name: 'Create list' }))

    await waitFor(() => expect(screen.getByRole('button', { name: 'Create list' })).toBeEnabled())
    expect(onError).toHaveBeenCalledOnce()
    expect(nameField()).toHaveValue('Reading')
  })
})
