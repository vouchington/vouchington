import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { useEffect, useRef, useState } from 'react'
import { describe, expect, it } from 'vitest'
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet'

/** Focuses itself when it mounts, before Radix looks for a field to focus. */
function EagerField() {
  const field = useRef<HTMLInputElement>(null)
  useEffect(() => field.current?.focus(), [])
  return (
    <input
      ref={field}
      aria-label='Field'
    />
  )
}

function DialogWithEagerField(props: Props) {
  return (
    <Dialog {...props}>
      <DialogContent>
        <DialogTitle>Title</DialogTitle>
        <DialogDescription>Text</DialogDescription>
        <EagerField />
      </DialogContent>
    </Dialog>
  )
}

type Props = { open: boolean; onOpenChange: (open: boolean) => void }
type ContentProps = { onCloseAutoFocus?: (event: Event) => void }

function PlainDialog({ onCloseAutoFocus, ...props }: Props & ContentProps) {
  return (
    <Dialog {...props}>
      <DialogContent onCloseAutoFocus={onCloseAutoFocus}>
        <DialogTitle>Title</DialogTitle>
        <DialogDescription>Text</DialogDescription>
      </DialogContent>
    </Dialog>
  )
}

function Alert(props: Props) {
  return (
    <AlertDialog {...props}>
      <AlertDialogContent>
        <AlertDialogTitle>Title</AlertDialogTitle>
        <AlertDialogDescription>Text</AlertDialogDescription>
        <AlertDialogCancel>Cancel</AlertDialogCancel>
      </AlertDialogContent>
    </AlertDialog>
  )
}

function SidePanel(props: Props) {
  return (
    <Sheet {...props}>
      <SheetContent>
        <SheetTitle>Title</SheetTitle>
        <SheetDescription>Text</SheetDescription>
      </SheetContent>
    </Sheet>
  )
}

function Page({ Shown }: { Shown: (props: Props) => React.ReactNode }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button
        type='button'
        onClick={() => setOpen(true)}
      >
        Open
      </button>
      <button type='button'>Other</button>
      <Shown
        open={open}
        onOpenChange={setOpen}
      />
    </>
  )
}

async function openAndClose(role: string) {
  const opener = screen.getByRole('button', { name: 'Open' })
  opener.focus()
  fireEvent.click(opener)
  const dialog = await screen.findByRole(role)
  await waitFor(() => expect(dialog).toContainElement(document.activeElement as HTMLElement))
  fireEvent.keyDown(document.activeElement!, { key: 'Escape' })
  await waitFor(() => expect(screen.queryByRole(role)).toBeNull())
  return opener
}

describe('useReturnFocus', () => {
  it.each([
    ['dialog', 'dialog', PlainDialog],
    ['alert dialog', 'alertdialog', Alert],
    ['side panel', 'dialog', SidePanel],
    ['dialog whose field focuses itself', 'dialog', DialogWithEagerField],
  ])('returns the focus to the button that opened a %s', async (_name, role, Shown) => {
    render(<Page Shown={Shown} />)
    const opener = await openAndClose(role)
    await waitFor(() => expect(opener).toHaveFocus())
  })

  it('leaves the focus to a dialog that places it itself', async () => {
    render(
      <Page
        Shown={props => (
          <PlainDialog
            {...props}
            onCloseAutoFocus={event => {
              event.preventDefault()
              screen.getByRole('button', { name: 'Other' }).focus()
            }}
          />
        )}
      />,
    )
    await openAndClose('dialog')
    await waitFor(() => expect(screen.getByRole('button', { name: 'Other' })).toHaveFocus())
  })
})
