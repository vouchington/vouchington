import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { List } from '@/types/api-responses'

const { push, refresh } = vi.hoisted(() => ({
  push: vi.fn<VitestLooseMock>(),
  refresh: vi.fn<VitestLooseMock>(),
}))

vi.mock(
  import('next/navigation'),
  () => ({ useRouter: () => ({ push, refresh }) }) as unknown as typeof import('next/navigation'),
)
vi.mock(import('../list-form-dialog'), () => ({
  default: ({ list, onClose, onSaved }) => (
    <dialog open>
      <button
        type='button'
        onClick={onClose}
      >
        Close
      </button>
      <button
        type='button'
        onClick={() => onSaved({ id: list?.id ?? 'new-list' } as List)}
      >
        Save
      </button>
    </dialog>
  ),
}))

import { CreateListButton } from '../create-list-button'
import { EditListButton } from '../edit-list-button'

const list = { id: 'list-1', name: 'Reading', description: null, visibility: 'private' } as const

describe('list form buttons', () => {
  beforeEach(() => vi.clearAllMocks())

  it('refreshes the page after an edit is saved', async () => {
    render(<EditListButton list={list} />)
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Save' }))

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(refresh).toHaveBeenCalledOnce()
  })

  it('leaves the page alone when an edit is closed', async () => {
    render(<EditListButton list={list} />)
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Close' }))

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(refresh).not.toHaveBeenCalled()
  })

  it('opens the list that was created', async () => {
    render(<CreateListButton />)
    fireEvent.click(screen.getByRole('button', { name: 'New list' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Save' }))

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(push).toHaveBeenCalledExactlyOnceWith('/list/new-list')
    // Without this, Back shows the page as it was before the list existed.
    expect(refresh).toHaveBeenCalledOnce()
  })

  it('stays on the page when a new list is closed', async () => {
    render(<CreateListButton />)
    fireEvent.click(screen.getByRole('button', { name: 'New list' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Close' }))

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(push).not.toHaveBeenCalled()
  })
})
