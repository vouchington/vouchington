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
 * Rows carry `data-focus-row={id}`. After a removal the focus goes to the next row, or else the
 * previous one. `data-focus-fallback` marks the element to use when no row is left.
 */
export function useRowFocus({
  editingId,
  confirmingId,
}: RowState): RefObject<HTMLDivElement | null> {
  const container = useRef<HTMLDivElement>(null)
  const previous = useRef<RowState>({ editingId, confirmingId })
  const order = useRef<string[]>([])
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
    if (!container.current) return
    const rowsBefore = order.current
    const rows = Array.from(
      container.current.querySelectorAll<HTMLElement>('[data-focus-row]'),
      row => row.dataset.focusRow ?? '',
    )
    order.current = rows
    if (!wanted.current) return
    if (!rows.includes(wanted.current.rowId)) {
      const neighbor = findNeighbor(wanted.current.rowId, rowsBefore, rows)
      if (neighbor) wanted.current = { rowId: neighbor, selector: BUTTON }
    }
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

/** The nearest remaining row: the one after the removed row, or else the one before it. */
function findNeighbor(removedId: string, before: string[], remaining: string[]) {
  const index = before.indexOf(removedId)
  if (index === -1) return undefined
  const stays = (id: string) => remaining.includes(id)
  return before.slice(index + 1).find(stays) ?? before.slice(0, index).findLast(stays)
}
