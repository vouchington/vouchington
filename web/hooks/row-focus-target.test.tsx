import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { useRowFocus } from './use-row-focus'

function List({ rows, hasMore }: { rows: string[]; hasMore: boolean }) {
  const container = useRowFocus({ editingId: null, confirmingId: null })
  return (
    <>
      <p>Plain text</p>
      <div ref={container}>
        {rows.map(row => (
          <div
            key={row}
            data-focus-row={row}
          >
            <button type='button'>Open {row}</button>
          </div>
        ))}
        {hasMore && <button type='button'>Load more</button>}
      </div>
    </>
  )
}

/** Uses Load more, whose button is disabled while it loads, and then gets the last page. */
function loadLastPage(whileLoading: () => void) {
  const { rerender } = render(
    <List
      rows={['a']}
      hasMore
    />,
  )
  const button = screen.getByRole('button', { name: 'Load more' })
  fireEvent.pointerDown(button)
  button.focus()
  rerender(
    <List
      rows={['a']}
      hasMore
    />,
  )
  button.blur()
  whileLoading()
  rerender(
    <List
      rows={['a', 'b']}
      hasMore={false}
    />,
  )
}

describe('focus after a button outside the rows disappears', () => {
  it('moves to the first new row', () => {
    loadLastPage(() => undefined)

    expect(screen.getByRole('button', { name: 'Open b' })).toHaveFocus()
  })

  it('stays where it is after a press on plain text', () => {
    loadLastPage(() => fireEvent.pointerDown(screen.getByText('Plain text')))

    expect(document.body).toHaveFocus()
  })
})
