'use client'

import {
  createContext,
  useContext,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from 'react'

interface MenuDialog {
  trigger: RefObject<HTMLButtonElement | null>
  open: (dialog: ReactNode) => void
  handleClose: () => void
  active: boolean
}

const MenuDialogContext = createContext<MenuDialog | null>(null)

export function useMenuDialog() {
  const menu = useContext(MenuDialogContext)
  if (!menu) throw new Error('Menu dialogs require a dropdown menu')
  return menu
}

// Radix unmounts the content after selection. Keep the selected dialog and
// its pending requests alive alongside the menu instead.
export function MenuDialogHost({ children }: { children: ReactNode }) {
  const trigger = useRef<HTMLButtonElement>(null)
  const [dialog, setDialog] = useState<ReactNode>(null)
  const active = dialog !== null
  const menu = useMemo<MenuDialog>(
    () => ({
      trigger,
      active,
      open: setDialog,
      handleClose() {
        setDialog(null)
        // Wait for the dialog focus trap to unmount.
        requestAnimationFrame(() => trigger.current?.focus())
      },
    }),
    [active],
  )

  return (
    <MenuDialogContext.Provider value={menu}>
      {children}
      {dialog}
    </MenuDialogContext.Provider>
  )
}
