import '@/test-helpers/next-navigation.mock-support'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { ApiError } from '@vouchington/api-client'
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
function renderDialog(existing?: List, onClose = vi.fn<VitestLooseMock>()) {
  const { promise, resolve: handleSaved } = Promise.withResolvers<List>()
  render(
    <ListFormDialog
      list={existing}
      onClose={onClose}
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

  it('asks before discarding a changed description', () => {
    void renderDialog(list)
    fireEvent.change(screen.getByDisplayValue(list.description ?? ''), {
      target: { value: 'draft' },
    })
    fireEvent.keyDown(nameField(), { key: 'Escape' })
    expect(screen.getByRole('alertdialog')).toBeVisible()
  })

  it('creates a list that only its owner can see unless they choose otherwise', async () => {
    createList.mockResolvedValue({ list })
    const saved = renderDialog()
    expect(screen.getByRole('button', { name: 'Create list' })).toBeDisabled()

    fireEvent.change(nameField(), { target: { value: '  Reading ' } })
    fireEvent.click(screen.getByRole('button', { name: 'Create list' }))

    await expect(saved).resolves.toStrictEqual(list)
    expect(createList).toHaveBeenCalledWith(
      {
        name: 'Reading',
        description: null,
        visibility: 'private',
      },
      expect.any(String),
    )
  })

  it('returns the focus to the button that opened it', async () => {
    render(<button type='button'>New list</button>)
    const opener = screen.getByRole('button', { name: 'New list' })
    opener.focus()
    const { unmount } = render(
      <ListFormDialog
        onClose={vi.fn<VitestLooseMock>()}
        onSaved={vi.fn<VitestLooseMock>()}
      />,
    )
    expect(opener).not.toHaveFocus()

    unmount()

    await waitFor(() => expect(opener).toHaveFocus())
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
      description: null,
      visibility: 'unlisted',
    })
  })

  it('only submits a changed name when another tab may have made the list private', async () => {
    updateList.mockResolvedValue({ list: { ...list, name: 'Books', visibility: 'private' } })
    const saved = renderDialog(list)
    fireEvent.change(nameField(), { target: { value: 'Books' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))

    await expect(saved).resolves.toMatchObject({ visibility: 'private' })
    expect(updateList).toHaveBeenCalledWith('list-1', { name: 'Books' })
  })

  it('stays open while a save is running', async () => {
    const saving = Promise.withResolvers<{ list: List }>()
    createList.mockReturnValue(saving.promise)
    const onClose = vi.fn<VitestLooseMock>()
    const saved = renderDialog(undefined, onClose)
    fireEvent.change(nameField(), { target: { value: 'Reading' } })
    fireEvent.click(screen.getByRole('button', { name: 'Create list' }))

    fireEvent.keyDown(nameField(), { key: 'Escape' })
    expect(onClose).not.toHaveBeenCalled()
    expect(nameField()).toHaveAttribute('readonly')
    expect(screen.getByRole('textbox', { name: 'Description (optional)' })).toBeDisabled()
    expect(screen.getByRole('radio', { name: 'Anyone with the link' })).toBeDisabled()

    saving.resolve({ list })
    await expect(saved).resolves.toStrictEqual(list)
  })

  it('closes on Escape before a save', () => {
    const onClose = vi.fn<VitestLooseMock>()
    void renderDialog(undefined, onClose)

    fireEvent.keyDown(nameField(), { key: 'Escape' })

    expect(onClose).toHaveBeenCalledOnce()
  })

  it.each([
    ['Name', 255],
    ['Description (optional)', 1000],
  ])('counts an emoji in %s as one character, as the server does', (label, max) => {
    void renderDialog(list)
    const field = screen.getByRole('textbox', { name: label })
    const save = screen.getByRole('button', { name: 'Save changes' })

    fireEvent.change(field, { target: { value: '😀'.repeat(max) } })
    expect(field).toBeValid()
    expect(save).toBeEnabled()

    fireEvent.change(field, { target: { value: '😀'.repeat(max + 1) } })
    expect(field).toBeInvalid()
    expect(field).toHaveAccessibleDescription(expect.stringContaining('characters or fewer'))
    expect(save).toBeDisabled()
  })

  it('offers to recover a draft if another session deleted the list', async () => {
    const error = new ApiError('List not found', 404)
    updateList.mockRejectedValueOnce(error)
    void renderDialog(list)
    fireEvent.change(nameField(), { target: { value: 'New draft' } })
    const save = screen.getByRole('button', { name: 'Save changes' })
    fireEvent.click(save)
    await waitFor(() => expect(save).toBeEnabled())
    expect(onError).toHaveBeenCalledExactlyOnceWith(error, {
      fallback: 'This entry is no longer available. Copy your changes before reloading.',
      useServerMessage: false,
    })
    expect(nameField()).toHaveValue('New draft')
    expect(nameField()).not.toHaveAttribute('readonly')
  })

  it('keeps the form and its text when the save fails', async () => {
    createList.mockRejectedValue(new Error('boom'))
    void renderDialog()

    fireEvent.change(nameField(), { target: { value: 'Reading' } })
    fireEvent.click(screen.getByRole('button', { name: 'Create list' }))

    await waitFor(() => expect(screen.getByRole('button', { name: 'Create list' })).toBeEnabled())
    expect(onError).toHaveBeenCalledOnce()
    expect(nameField()).toHaveValue('Reading')
    expect(nameField()).toBeEnabled()
    expect(screen.getByRole('textbox', { name: 'Description (optional)' })).toBeEnabled()
    expect(screen.getByRole('radio', { name: 'Anyone with the link' })).toBeEnabled()
  })
})
