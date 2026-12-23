import { fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { describe, expect, it } from 'vitest'
import { useRowFocus } from './use-row-focus'

/** Three rows that switch like the ones on the cards page. `busy` stands for a request in progress. */
function Rows() {
  const [ids, setIds] = useState(['a', 'b', 'c'])
  const [editingId, setEditingId] = useState<string | null>(null)
  const [confirmingId, setConfirmingId] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const container = useRowFocus({ editingId, confirmingId })
  return (
    <>
      <div ref={container}>
        {ids.map(id => (
          <div
            key={id}
            data-focus-row={id}
          >
            {editingId === id ? (
              <form>
                <input aria-label={`Amount ${id}`} />
                <button
                  type='button'
                  onClick={() => {
                    setBusy(true)
                    setEditingId(null)
                  }}
                >
                  Save {id}
                </button>
              </form>
            ) : confirmingId === id ? (
              <p>
                <button
                  type='button'
                  onClick={() => {
                    setIds(previous => previous.filter(other => other !== id))
                    setConfirmingId(null)
                  }}
                >
                  Confirm {id}
                </button>
                <button
                  type='button'
                  onClick={() => setConfirmingId(null)}
                >
                  Keep {id}
                </button>
              </p>
            ) : (
              <>
                <button
                  type='button'
                  disabled={busy}
                  onClick={() => setEditingId(id)}
                >
                  Edit {id}
                </button>
                <button
                  type='button'
                  disabled={busy}
                  onClick={() => setConfirmingId(id)}
                >
                  Remove {id}
                </button>
              </>
            )}
          </div>
        ))}
        <p
          data-focus-fallback
          tabIndex={-1}
        >
          Add one
        </p>
      </div>
      <button
        type='button'
        onClick={() => setBusy(false)}
      >
        Finish
      </button>
    </>
  )
}

/** Presses a button the way a keyboard does, with the focus on it. */
function press(name: string) {
  const button = screen.getByRole('button', { name })
  button.focus()
  fireEvent.click(button)
}

describe('useRowFocus', () => {
  it('moves to the first field of the row being edited', () => {
    render(<Rows />)
    press('Edit b')
    expect(screen.getByRole('textbox', { name: 'Amount b' })).toHaveFocus()
  })

  it('returns to the row once its buttons work again after a save', () => {
    render(<Rows />)
    press('Edit b')
    press('Save b')
    expect(document.body).toHaveFocus()
    // Not press(): only the request finishing, with the focus still lost.
    fireEvent.click(screen.getByRole('button', { name: 'Finish' }))
    expect(screen.getByRole('button', { name: 'Edit b' })).toHaveFocus()
  })

  it('leaves the focus where the person moved it during a save', () => {
    render(<Rows />)
    press('Edit b')
    press('Save b')
    press('Finish')
    expect(screen.getByRole('button', { name: 'Finish' })).toHaveFocus()
  })

  it('returns to the row when a removal is cancelled', () => {
    render(<Rows />)
    press('Remove b')
    press('Keep b')
    expect(screen.getByRole('button', { name: 'Edit b' })).toHaveFocus()
  })

  it('moves to the next row after a removal, then the previous one, then the fallback', () => {
    render(<Rows />)
    press('Remove b')
    press('Confirm b')
    expect(screen.getByRole('button', { name: 'Edit c' })).toHaveFocus()
    press('Remove c')
    press('Confirm c')
    expect(screen.getByRole('button', { name: 'Edit a' })).toHaveFocus()
    press('Remove a')
    press('Confirm a')
    expect(screen.getByText('Add one')).toHaveFocus()
  })
})
