import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { LostFocus } from './lost-focus'

interface ListProps {
  rows: string[]
  editing?: string
  withoutButton?: string
}

function List({ rows, editing, withoutButton }: ListProps) {
  return (
    <>
      <LostFocus />
      <ul>
        {rows.map(row => (
          <li
            key={row}
            data-testid={row}
          >
            {row === editing && <input aria-label='Name' />}
            {row !== editing && row !== withoutButton && (
              <button type='button'>{`Remove ${row}`}</button>
            )}
          </li>
        ))}
      </ul>
    </>
  )
}

function press(name: string) {
  const button = screen.getByText(name)
  button.focus()
  fireEvent.keyDown(button, { key: 'Enter' })
}

describe('LostFocus', () => {
  it('moves to the next row, not to its button, when a row is removed', async () => {
    const { rerender } = render(<List rows={['a', 'b', 'c']} />)
    press('Remove b')
    rerender(<List rows={['a', 'c']} />)
    await waitFor(() => expect(screen.getByTestId('c')).toHaveFocus())
  })

  it('moves to the row before when the last row is removed', async () => {
    const { rerender } = render(<List rows={['a', 'b']} />)
    press('Remove b')
    rerender(<List rows={['a']} />)
    await waitFor(() => expect(screen.getByTestId('a')).toHaveFocus())
  })

  it('moves to the row when only its button goes', async () => {
    const { rerender } = render(<List rows={['a', 'b']} />)
    press('Remove a')
    rerender(
      <List
        rows={['a', 'b']}
        withoutButton='a'
      />,
    )
    await waitFor(() => expect(screen.getByTestId('a')).toHaveFocus())
  })

  it('moves to the field of a form that replaces the button', async () => {
    const { rerender } = render(<List rows={['a', 'b']} />)
    press('Remove a')
    rerender(
      <List
        rows={['a', 'b']}
        editing='a'
      />,
    )
    await waitFor(() => expect(screen.getByLabelText('Name')).toHaveFocus())
  })

  it('does nothing after a click', async () => {
    const { rerender } = render(<List rows={['a', 'b']} />)
    press('Remove a')
    fireEvent.pointerDown(screen.getByText('Remove a'))
    rerender(<List rows={['b']} />)
    // The move would run in a timer of the same length, set before this one.
    for (const _ of [1, 2]) {
      // oxlint-disable-next-line no-await-in-loop -- the second timer has to be set after the first ran
      await new Promise<void>(resolve => {
        setTimeout(resolve)
      })
    }
    expect(document.body).toHaveFocus()
  })
})
