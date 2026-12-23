/**
 * Central registry of keyboard shortcuts used throughout the app.
 * Provides shortcut definitions, input-target guard, and display helpers.
 */

import type { MessageKey } from '@ts-shared/ui-messages'

type ShortcutModifier = 'meta' | 'none'

export interface KeyboardShortcut {
  id: string
  key: string
  modifier: ShortcutModifier
  description: MessageKey
  category: MessageKey
}

export const KEYBOARD_SHORTCUTS: KeyboardShortcut[] = [
  {
    id: 'search',
    key: 'k',
    modifier: 'meta',
    description: 'extracted.lib.keyboardShortcuts.openTheGlobalSearchDialog_2bd21641',
    category: 'extracted.lib.keyboardShortcuts.navigation_3db65f8c',
  },
  {
    id: 'sidebar',
    key: '/',
    modifier: 'meta',
    description: 'extracted.lib.keyboardShortcuts.expandOrCollapseTheSidebar_a34dc68f',
    category: 'extracted.lib.keyboardShortcuts.navigation_3db65f8c',
  },
  {
    id: 'settings',
    key: '.',
    modifier: 'meta',
    description: 'extracted.lib.keyboardShortcuts.goToPreferencesSignedInUsers_f9f292e4',
    category: 'extracted.lib.keyboardShortcuts.navigation_3db65f8c',
  },
  {
    id: 'aside',
    key: '\\',
    modifier: 'meta',
    description: 'extracted.lib.keyboardShortcuts.showOrHideThePageSidebar_499dba09',
    category: 'extracted.lib.keyboardShortcuts.navigation_3db65f8c',
  },
  {
    id: 'go-home',
    key: 'g h',
    modifier: 'none',
    label: 'Go to home',
    description: 'extracted.lib.keyboardShortcuts.goToHome',
    category: 'extracted.lib.keyboardShortcuts.navigation_3db65f8c',
  },
  {
    id: 'go-feed',
    key: 'g f',
    modifier: 'none',
    label: 'Go to your feed',
    description: 'extracted.lib.keyboardShortcuts.goToFeed',
    category: 'extracted.lib.keyboardShortcuts.navigation_3db65f8c',
  },
  {
    id: 'go-notifications',
    key: 'g n',
    modifier: 'none',
    label: 'Go to notifications',
    description: 'extracted.lib.keyboardShortcuts.goToNotifications',
    category: 'extracted.lib.keyboardShortcuts.navigation_3db65f8c',
  },
  {
    id: 'go-messages',
    key: 'g m',
    modifier: 'none',
    label: 'Go to messages',
    description: 'extracted.lib.keyboardShortcuts.goToMessages',
    category: 'extracted.lib.keyboardShortcuts.navigation_3db65f8c',
  },
  {
    id: 'next-item',
    key: 'j',
    modifier: 'none',
    label: 'Next item',
    description: 'extracted.lib.keyboardShortcuts.nextItem',
    category: 'extracted.lib.keyboardShortcuts.listsAndPosts',
  },
  {
    id: 'previous-item',
    key: 'k',
    modifier: 'none',
    label: 'Previous item',
    description: 'extracted.lib.keyboardShortcuts.previousItem',
    category: 'extracted.lib.keyboardShortcuts.listsAndPosts',
  },
  {
    id: 'open-item',
    key: 'o',
    modifier: 'none',
    label: 'Open item',
    description: 'extracted.lib.keyboardShortcuts.openItem',
    category: 'extracted.lib.keyboardShortcuts.listsAndPosts',
  },
  {
    id: 'save-item',
    key: 's',
    modifier: 'none',
    label: 'Save item',
    description: 'extracted.lib.keyboardShortcuts.saveItem',
    category: 'extracted.lib.keyboardShortcuts.listsAndPosts',
  },
  {
    id: 'create-post',
    key: 'c',
    modifier: 'none',
    label: 'Create a post',
    description: 'extracted.lib.keyboardShortcuts.createPost',
    category: 'extracted.lib.keyboardShortcuts.listsAndPosts',
  },
  {
    id: 'shortcuts-help',
    key: '?',
    modifier: 'none',
    description: 'extracted.lib.keyboardShortcuts.openThisKeyboardShortcutsDialog_a33c31ef',
    category: 'extracted.lib.keyboardShortcuts.general_c910d474',
  },
]

/**
 * Returns true when the keyboard event originated from an interactive text input.
 * Use this to suppress global shortcuts while the user is typing.
 */
export function isInputTarget(event: KeyboardEvent): boolean {
  const target = event.target as HTMLElement | null
  if (!target) return false
  const tag = target.tagName
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true
  // Walk up the DOM to handle elements nested inside a contenteditable container
  // (the target itself may have contentEditable === 'inherit' when nested)
  let el: Element | null = target
  while (el) {
    if ((el as HTMLElement).contentEditable === 'true') return true
    el = el.parentElement
  }
  return false
}

/**
 * Returns the display string for a shortcut key combination.
 * Example: formatShortcut({ key: 'k', modifier: 'meta' }, true) → '⌘K'
 */
export function formatShortcut(shortcut: KeyboardShortcut, isMac: boolean): string {
  const key = shortcut.key === '?' ? '?' : shortcut.key.toUpperCase()
  if (shortcut.modifier === 'none') return key
  return isMac ? `⌘${key}` : `Ctrl+${key}`
}
