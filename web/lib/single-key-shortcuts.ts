'use client'

import { useSyncExternalStore } from 'react'
import { isInputTarget } from '@/lib/keyboard-shortcuts'
import { subscribePreference } from '@/lib/preferences/cross-tab'
import { getPreference, setPreference } from '@/lib/preferences/storage'

const KEY = 'single-key-shortcuts'
const listeners = new Set<() => void>()
// Keeps the choice until the page reloads in a browser that blocks site storage.
let chosen: 'on' | 'off' | undefined

function isEnabled(): boolean {
  return (getPreference(KEY) ?? chosen) !== 'off'
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  const unsubscribe = subscribePreference(KEY, listener)
  return () => {
    listeners.delete(listener)
    unsubscribe()
  }
}

export function setSingleKeyShortcutsEnabled(enabled: boolean): void {
  chosen = enabled ? 'on' : 'off'
  setPreference(KEY, chosen)
  for (const listener of listeners) listener()
}

export function useSingleKeyShortcutsEnabled(): boolean {
  return useSyncExternalStore(subscribe, isEnabled, () => true)
}

/**
 * True when a plain key press may run a shortcut. Every letter or symbol shortcut without Ctrl, Cmd
 * or Alt must ask this first: speech input can press single keys by accident, so WCAG 2.1.4 needs a
 * way to turn them off.
 */
export function isSingleKeyPress(event: KeyboardEvent): boolean {
  return (
    !event.defaultPrevented &&
    !event.isComposing &&
    !event.metaKey &&
    !event.ctrlKey &&
    !event.altKey &&
    !isInputTarget(event) &&
    isEnabled()
  )
}
