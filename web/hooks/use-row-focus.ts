'use client'

import { useEffect, useRef, type RefObject } from 'react'

const FIELD = 'input:not(:disabled), textarea:not(:disabled), button:not(:disabled)'
const BUTTON = 'button:not(:disabled)'

interface RowState {
  editingId: string | null
  confirmingId: string | null
}

/**
 * Keeps the keyboard focus in a list whose rows switch between a summary and an edit form. The
 * switch removes the focused button, and the browser then drops the focus to the page body.
 *
 * Rows carry `data-focus-row={id}`. One element that always stays carries `data-focus-fallback`.
 */
export function useRowFocus({
  editingId,
  confirmingId,
}: RowState): RefObject<HTMLDivElement | null> {
  const container = useRef<HTMLDivElement>(null)
  const previous = useRef<RowState>({ editingId, confirmingId })
  const wanted = useRef<{ rowId: string; selector: string } | null>(null)

  // Runs after every render, because the row's buttons are disabled until its request has settled.
  useEffect(() => {
    const before = previous.current
    previous.current = { editingId, confirmingId }
    if (editingId && editingId !== before.editingId) {
      wanted.current = { rowId: editingId, selector: FIELD }
    } else if (!editingId && before.editingId) {
      wanted.current = { rowId: before.editingId, selector: BUTTON }
      // oxlint-disable-next-line react-you-might-not-need-an-effect/no-event-handler -- the button to focus exists only after the row has rendered
    } else if (!confirmingId && before.confirmingId) {
      wanted.current = { rowId: before.confirmingId, selector: BUTTON }
    }
    if (!wanted.current || !container.current) return
    const { rowId, selector } = wanted.current
    const focused = document.activeElement
    const lost = !focused || focused === document.body
    const row = container.current.querySelector(`[data-focus-row="${rowId}"]`)
    const target = row
      ? row.querySelector<HTMLElement>(selector)
      : container.current.querySelector<HTMLElement>('[data-focus-fallback]')
    if (lost && !target) return
    wanted.current = null
    if (lost) target?.focus()
  })

  return container
}
