'use client'

import { useEffect, useEffectEvent, useRef } from 'react'
import { isSingleKeyPress } from '@/lib/single-key-shortcuts'

const GO_TO_PATHS = new Map([
  ['h', { path: '/', signedIn: false }],
  ['f', { path: '/feed/posts', signedIn: true }],
  ['n', { path: '/my/notifications', signedIn: true }],
  ['m', { path: '/messages', signedIn: true }],
])
const GO_TO_WAIT_MS = 1500
const OPEN_LAYER =
  'dialog[open], [role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]'

type Options = {
  isAuthenticated: boolean
  onOpenWrite: () => void
  push: (url: string) => void
}

/** Moves the real focus, so Enter opens the item and a screen reader announces it. */
function focusItem(direction: 1 | -1) {
  const items = [...document.querySelectorAll<HTMLElement>('main [data-shortcut-item]')].filter(
    item => item.getClientRects().length > 0,
  )
  const active = document.activeElement
  const isInMain =
    active !== null && active.closest('main') !== null && active.id !== 'main-content'
  const next = isInMain
    ? direction === 1
      ? items.find(item => active.compareDocumentPosition(item) & Node.DOCUMENT_POSITION_FOLLOWING)
      : items.findLast(
          item => active.compareDocumentPosition(item) & Node.DOCUMENT_POSITION_PRECEDING,
        )
    : direction === 1
      ? items.find(item => item.getBoundingClientRect().top >= 0)
      : items.findLast(item => item.getBoundingClientRect().top < 0)
  if (!next) return
  next.focus({ preventScroll: true })
  // Centered, so the sticky top bar never covers it.
  next.scrollIntoView({ block: 'center' })
}

function openItem() {
  const active = document.activeElement
  if (active instanceof HTMLElement && active.matches('[data-shortcut-item]')) active.click()
}

/** Saves the item that has the focus, or else the one the page is about. */
function saveItem() {
  const row = document.activeElement?.closest('[data-shortcut-row]') ?? null
  const scope = row ?? document.querySelector('main')
  // Rows nest: a comment holds its replies, whose buttons must not stand in for its own.
  const button = [...(scope?.querySelectorAll<HTMLElement>('[data-shortcut-save]') ?? [])].find(
    save => save.closest('[data-shortcut-row]') === row,
  )
  button?.click()
}

export function usePageShortcuts({ isAuthenticated, onOpenWrite, push }: Options) {
  const goToStartedAt = useRef(Number.NEGATIVE_INFINITY)

  const handleKeyDown = useEffectEvent((event: KeyboardEvent) => {
    if (event.repeat && event.key !== 'j' && event.key !== 'k') return
    if (!isSingleKeyPress(event) || document.querySelector(OPEN_LAYER)) return

    const isGoingTo = event.timeStamp - goToStartedAt.current < GO_TO_WAIT_MS
    goToStartedAt.current = Number.NEGATIVE_INFINITY
    if (isGoingTo) {
      const target = GO_TO_PATHS.get(event.key)
      if (!target || (target.signedIn && !isAuthenticated)) return
      event.preventDefault()
      push(target.path)
      return
    }

    const action = new Map([
      ['j', () => focusItem(1)],
      ['k', () => focusItem(-1)],
      ['o', openItem],
      ['s', saveItem],
      ['c', () => isAuthenticated && onOpenWrite()],
      ['g', () => (goToStartedAt.current = event.timeStamp)],
    ]).get(event.key)
    if (!action) return
    event.preventDefault()
    action()
  })

  useEffect(() => {
    // The window's bubble phase runs last, so a queue that already used the key wins.
    // ast-grep-ignore: web-page-wide-keydown-uses-shared-check -- single keys go through isSingleKeyPress
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [])
}
