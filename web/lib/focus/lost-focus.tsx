'use client'

import { useEffect } from 'react'

const FIELD =
  'input:not(:disabled):not([type="hidden"]), select:not(:disabled), textarea:not(:disabled)'
const ITEM = 'li, tr, article, [role="listitem"], [role="row"]'

/**
 * Moves the keyboard focus when the focused element is removed. The browser drops it to the page, and
 * the next Tab would start at the top.
 *
 * A form that replaced the element gets the focus on its first field. When only the element is gone,
 * the row around it gets the focus. When the row is gone, the next one does, or else the one before.
 * It never focuses a button: one more Enter must not do something that nobody chose.
 *
 * It waits until the page's own code has run, so a component can still choose a better place.
 *
 * It does nothing after a click or tap, or when something else has taken the focus.
 */
export function LostFocus() {
  useEffect(watchLostFocus, [])
  return null
}

function watchLostFocus() {
  let last: Element | null = null
  let usesKeyboard = false

  function onFocusIn(event: FocusEvent) {
    last = event.target instanceof Element ? event.target : null
  }
  function onKeyDown(event: KeyboardEvent) {
    if (event.target !== document.body) usesKeyboard = true
  }
  function onPointerDown() {
    usesKeyboard = false
  }
  let pending: MutationRecord[] = []
  let timer: ReturnType<typeof setTimeout> | undefined

  function move() {
    const records = pending
    pending = []
    timer = undefined
    if (!usesKeyboard || !last || last.isConnected) return
    if (document.activeElement && document.activeElement !== document.body) return
    findHeir(last, records)?.focus({ preventScroll: true })
  }
  function onChange(records: MutationRecord[]) {
    if (!last || last.isConnected) return
    pending = [...pending, ...records]
    timer ??= setTimeout(move)
  }

  const observer = new MutationObserver(onChange)
  document.addEventListener('focusin', onFocusIn)
  // ast-grep-ignore: web-page-wide-keydown-uses-shared-check -- not a shortcut: notes that the keyboard was used last
  document.addEventListener('keydown', onKeyDown, true)
  document.addEventListener('pointerdown', onPointerDown, true)
  observer.observe(document.body, { childList: true, subtree: true })
  return () => {
    observer.disconnect()
    clearTimeout(timer)
    document.removeEventListener('focusin', onFocusIn)
    document.removeEventListener('keydown', onKeyDown, true)
    document.removeEventListener('pointerdown', onPointerDown, true)
  }
}

/** The element to focus after `lost` was removed, from the browser's record of what changed around it. */
function findHeir(lost: Node, records: MutationRecord[]): HTMLElement | null {
  const removal = records.findLast(({ removedNodes }) =>
    Array.from(removedNodes).some(node => node.contains(lost)),
  )
  if (!removal) return null
  // The part of the page around it can be gone too.
  if (!removal.target.isConnected) return findHeir(removal.target, records)

  const around =
    removal.target instanceof Element ? removal.target.closest<HTMLElement>(ITEM) : null
  const added = records.flatMap(record => Array.from(record.addedNodes))
  for (const node of added) {
    const isHere = node.isConnected && (around ?? removal.target).contains(node)
    const field = isHere && node instanceof HTMLElement ? findField(node) : null
    if (field) return field
  }
  if (around) return own(around)

  const next = connected(removal.nextSibling, 'nextSibling', records)
  const previous = connected(removal.previousSibling, 'previousSibling', records)
  return (
    findPlace(previous ? previous.nextSibling : removal.target.firstChild, 'nextSibling') ??
    findPlace(next, 'nextSibling') ??
    findPlace(previous, 'previousSibling') ??
    (removal.target instanceof HTMLElement ? own(removal.target) : null)
  )
}

function findField(element: HTMLElement) {
  return element.matches(FIELD) ? element : element.querySelector<HTMLElement>(FIELD)
}

/** The first element from here on that is not a control. */
function findPlace(from: Node | null, side: 'nextSibling' | 'previousSibling') {
  for (let node = from; node; node = node[side]) {
    if (node instanceof HTMLElement && !node.matches(`button, a, ${FIELD}, :disabled`))
      return own(node)
  }
  return null
}

/** The sibling at the time of the removal, or the one behind it when that was removed as well. */
function connected(
  sibling: Node | null,
  side: 'nextSibling' | 'previousSibling',
  records: MutationRecord[],
): Node | null {
  let node = sibling
  while (node && !node.isConnected) {
    const removed: Node = node
    const record = records.findLast(({ removedNodes }) =>
      Array.from(removedNodes).includes(removed as ChildNode),
    )
    node = record?.[side] ?? null
  }
  return node
}

/** Makes an element that is not a control able to take the focus, without a stop for Tab. */
function own(element: HTMLElement) {
  if (!element.hasAttribute('tabindex')) element.setAttribute('tabindex', '-1')
  return element
}
