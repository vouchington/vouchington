import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { DeletePostMenuItem } from '../delete-post-menu-item'
import { UnpublishFromCommunityMenuItem } from '../unpublish-from-community-menu-item'

vi.mock(import('../use-delete-post'), () => ({
  useDeletePost: () => ({ isDeleting: true, handleDelete: vi.fn<VitestLooseMock>() }),
}))
vi.mock(import('../use-unpublish-from-community'), () => ({
  useUnpublishFromCommunity: () => ({
    isUnpublishing: true,
    handleUnpublish: vi.fn<VitestLooseMock>(),
  }),
}))

describe('Pending post actions', () => {
  it.each(['Delete', 'Unpublish'])('keeps a pending %s mounted on Escape', async name => {
    render(
      <DropdownMenu defaultOpen>
        <DropdownMenuTrigger>Actions</DropdownMenuTrigger>
        <DropdownMenuContent>
          <DeletePostMenuItem postIdOrSlug='post' />
          <UnpublishFromCommunityMenuItem
            communityId='community'
            postId='post'
          />
        </DropdownMenuContent>
      </DropdownMenu>,
    )
    fireEvent.click(screen.getByRole('menuitem', { name }))
    const dialog = await screen.findByRole('alertdialog')
    fireEvent.keyDown(dialog, { key: 'Escape' })
    expect(dialog).toBeInTheDocument()
  })
})
