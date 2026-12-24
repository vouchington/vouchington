'use client'

import { useState, type RefObject } from 'react'
import { useRowFocus } from './use-row-focus'

interface ActionFocus<Container extends HTMLElement> {
  listFocus: RefObject<Container | null>
  /** Runs what a button of a row does, and puts the focus back when it has ended. */
  runAction: (rowId: string, button: string, action: () => Promise<unknown>) => Promise<void>
}

/**
 * Keeps the keyboard focus in a list whose rows have buttons that a request disables or removes.
 * After the request the focus goes to the row if it has `data-focus-return`, else to the pressed
 * button or the row's Reconcile button, else to another enabled button of the row. When the row is
 * gone, it goes to the next row.
 *
 * Buttons carry `data-focus-action`: the name passed to `runAction`, or `reconcile`. A row without
 * buttons needs `data-focus-return` and a `tabIndex` of -1. See `useRowFocus` for the other attributes.
 */
export function useActionFocus<
  Container extends HTMLElement = HTMLDivElement,
>(): ActionFocus<Container> {
  const [acting, setActing] = useState<{ rowId: string; selector: string } | null>(null)
  const listFocus = useRowFocus<Container>({ editingId: null, confirmingId: null, acting })

  async function runAction(rowId: string, button: string, action: () => Promise<unknown>) {
    const pressed = {
      rowId,
      selector: `[data-focus-action="${button}"]:not(:disabled), [data-focus-action="reconcile"]`,
    }
    setActing(pressed)
    try {
      await action()
    } finally {
      // A button pressed in another row meanwhile now decides where the focus goes.
      setActing(current => (current === pressed ? null : current))
    }
  }

  return { listFocus, runAction }
}
