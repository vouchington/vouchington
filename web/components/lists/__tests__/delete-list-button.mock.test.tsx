import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { deleteList, replace } = vi.hoisted(() => ({
  deleteList: vi.fn<VitestLooseMock>(),
  replace: vi.fn<VitestLooseMock>(),
}))

vi.mock(
  import('next/navigation'),
  () => ({ useRouter: () => ({ replace }) }) as unknown as typeof import('next/navigation'),
)
vi.mock(import('@/lib/api/client/lists'), () => ({ deleteList }))
vi.mock(import('@/lib/on-error'), () => ({
  default: vi.fn<VitestLooseMock>(),
  onSuccess: vi.fn<VitestLooseMock>(),
}))

import { DeleteListButton } from '../delete-list-button'

function confirmDelete() {
  render(<DeleteListButton listId='list-1' />)
  fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
  fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
}

function pressEscape() {
  fireEvent.keyDown(screen.getByRole('alertdialog'), { key: 'Escape' })
}

describe('DeleteListButton', () => {
  beforeEach(() => vi.clearAllMocks())

  it('stays open while the list is being deleted', async () => {
    const pending = Promise.withResolvers<void>()
    deleteList.mockReturnValue(pending.promise)
    confirmDelete()
    pressEscape()
    expect(screen.getByRole('alertdialog')).toBeVisible()

    pending.resolve()
    await waitFor(() => expect(replace).toHaveBeenCalledExactlyOnceWith('/my/lists'))
  })

  it('can be closed after a failed delete', async () => {
    deleteList.mockRejectedValue(new Error('offline'))
    confirmDelete()
    await waitFor(() => expect(screen.getByRole('button', { name: 'Cancel' })).toBeEnabled())
    pressEscape()

    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(replace).not.toHaveBeenCalled()
  })
})
