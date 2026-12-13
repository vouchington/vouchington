import { useEffect, type ComponentProps } from 'react'
import dynamic from 'next/dynamic'

import { dialogPreloadHandlers, preloadDialogsWhenIdle } from '@/lib/preload-dialog'
import type { CommandSearch as CommandSearchComponent } from '@/components/command-search'
import type { KeyboardShortcutsDialog as KeyboardShortcutsDialogComponent } from '@/components/keyboard-shortcuts-dialog'
import type { WriteDialog as WriteDialogComponent } from './write-dialog'

// One import function per deferred dialog: the lazy component and the preload share it.
export const importCommandSearch = () =>
  import('@/components/command-search').then(m => m.CommandSearch)
export const importWriteDialog = () => import('./write-dialog').then(m => m.WriteDialog)
export const importKeyboardShortcutsDialog = () =>
  import('@/components/keyboard-shortcuts-dialog').then(m => m.KeyboardShortcutsDialog)

export const LazyCommandSearch = dynamic<ComponentProps<typeof CommandSearchComponent>>(
  importCommandSearch,
  { loading: () => null },
)
export const LazyWriteDialog = dynamic<ComponentProps<typeof WriteDialogComponent>>(
  importWriteDialog,
  {
    loading: () => null,
  },
)
export const LazyKeyboardShortcutsDialog = dynamic<
  ComponentProps<typeof KeyboardShortcutsDialogComponent>
>(importKeyboardShortcutsDialog, { loading: () => null })

export const searchPreloadHandlers = dialogPreloadHandlers(importCommandSearch)
export const writePreloadHandlers = dialogPreloadHandlers(importWriteDialog)

// Keyboard shortcuts open dialogs with no trigger to hover, so fetch the chunks once idle.
// The write dialog only mounts for a signed-in viewer.
export function usePreloadNavbarDialogs(isAuthenticated: boolean) {
  useEffect(
    () =>
      preloadDialogsWhenIdle(
        isAuthenticated
          ? [importCommandSearch, importKeyboardShortcutsDialog, importWriteDialog]
          : [importCommandSearch, importKeyboardShortcutsDialog],
      ),
    [isAuthenticated],
  )
}
