import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { toast } from 'sonner'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet'
import { Toaster } from '@/components/ui/sonner'
import { ThemeProvider } from '@/lib/preferences/theme-context'

async function showMessageOverDialog() {
  // Not dismissible, because the swipe to dismiss needs a real pointer.
  toast.error('You are signed out', {
    dismissible: false,
    action: <a href='#login'>Sign in</a>,
  })
  const link = await screen.findByText('Sign in')
  await waitFor(() => expect(document.body).toHaveStyle({ pointerEvents: 'none' }))
  return link
}

async function clickOutside(target: Element) {
  await act(async () => {
    fireEvent.pointerDown(target, { button: 0, pointerType: 'mouse' })
    fireEvent.click(target)
  })
}

describe('messages over an open dialog', () => {
  afterEach(() => {
    toast.dismiss()
  })

  it('keeps the dialog open when its message is clicked, and closes it on a click elsewhere', async () => {
    const onOpenChange = vi.fn<VitestLooseMock>()
    render(
      <ThemeProvider>
        <Toaster />
        <Dialog
          open
          onOpenChange={onOpenChange}
        >
          <DialogContent>
            <DialogTitle>Import</DialogTitle>
            <DialogDescription>Import a list</DialogDescription>
          </DialogContent>
        </Dialog>
      </ThemeProvider>,
    )
    const link = await showMessageOverDialog()

    await clickOutside(link)

    expect(onOpenChange).not.toHaveBeenCalled()
    expect(link.closest('[data-sonner-toaster]')).toHaveStyle({ pointerEvents: 'auto' })

    await clickOutside(document.body)

    expect(onOpenChange).toHaveBeenCalledExactlyOnceWith(false)
  })

  it('keeps the side panel open when its message is clicked, and closes it on a click elsewhere', async () => {
    const onOpenChange = vi.fn<VitestLooseMock>()
    render(
      <ThemeProvider>
        <Toaster />
        <Sheet
          open
          onOpenChange={onOpenChange}
        >
          <SheetContent>
            <SheetTitle>Filters</SheetTitle>
            <SheetDescription>Choose filters</SheetDescription>
          </SheetContent>
        </Sheet>
      </ThemeProvider>,
    )
    const link = await showMessageOverDialog()

    await clickOutside(link)

    expect(onOpenChange).not.toHaveBeenCalled()

    await clickOutside(document.body)

    expect(onOpenChange).toHaveBeenCalledExactlyOnceWith(false)
  })
})
