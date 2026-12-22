import { createRef } from 'react'
import { Tooltip, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { useMenuDialog } from '@/components/ui/menu-dialog'

function OpenItem() {
  const menu = useMenuDialog()
  return (
    <DropdownMenuItem
      onSelect={() =>
        menu.open(
          <button
            type='button'
            onClick={menu.handleClose}
          >
            Cancel
          </button>,
        )
      }
    >
      Open
    </DropdownMenuItem>
  )
}

describe('MenuDialogHost', () => {
  it('shares the menu button with its tooltip anchor', () => {
    const anchor = createRef<HTMLButtonElement>()
    render(
      <DropdownMenu>
        <TooltipProvider>
          <Tooltip>
            <TooltipTrigger
              asChild
              ref={anchor}
            >
              <DropdownMenuTrigger>Actions</DropdownMenuTrigger>
            </TooltipTrigger>
          </Tooltip>
        </TooltipProvider>
      </DropdownMenu>,
    )
    expect(anchor.current).toBe(screen.getByRole('button', { name: 'Actions' }))
  })

  it('keeps selected content mounted after the menu closes and restores focus on cancellation', async () => {
    render(
      <DropdownMenu defaultOpen>
        <DropdownMenuTrigger>Actions</DropdownMenuTrigger>
        <DropdownMenuContent>
          <OpenItem />
        </DropdownMenuContent>
      </DropdownMenu>,
    )
    const trigger = screen.getByRole('button', { name: 'Actions', hidden: true })
    fireEvent.click(screen.getByRole('menuitem'))
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull())
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(trigger).toHaveFocus())
  })
})
