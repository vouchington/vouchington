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

/** One row like those of referral links: its edit button stays, and moving it sends a request. */
function Labels() {
  const [editing, setEditing] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [moving, setMoving] = useState(false)
  const [atTop, setAtTop] = useState(false)
  const container = useRowFocus({
    editingId: editing ? 'a' : null,
    confirmingId: confirming ? 'a' : null,
    acting: moving ? { rowId: 'a', selector: '[data-move]:not(:disabled)' } : null,
  })
  return (
    <>
      <div ref={container}>
        <div data-focus-row='a'>
          {editing && <input aria-label='Label' />}
          <button
            type='button'
            disabled={moving}
            onClick={() => setEditing(true)}
          >
            Edit label
          </button>
          <button
            type='button'
            data-move
            disabled={moving || atTop}
            onClick={() => setMoving(true)}
          >
            Move up
          </button>
          {confirming ? (
            <p>
              <button
                type='button'
                data-focus-confirm
              >
                Confirm
              </button>
            </p>
          ) : (
            <button
              type='button'
              onClick={() => setConfirming(true)}
            >
              Remove
            </button>
          )}
        </div>
      </div>
      <button
        type='button'
        onClick={() => setMoving(false)}
      >
        Finish
      </button>
      <button
        type='button'
        onClick={() => {
          setMoving(false)
          setAtTop(true)
        }}
      >
        Finish at the top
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

/** A paged list: between the removal of its only loaded row and the next page it shows no row. */
function Paged() {
  const [ids, setIds] = useState(['a'])
  const container = useRowFocus({
    editingId: null,
    confirmingId: null,
    acting: { rowId: 'a', selector: 'button' },
  })
  return (
    <>
      <div ref={container}>
        {ids.map(id => (
          <button
            key={id}
            type='button'
            data-focus-row={id}
            data-focus-return
            onClick={() => setIds([])}
          >
            Remove {id}
          </button>
        ))}
      </div>
      <button
        type='button'
        onClick={() => setIds(['b', 'c'])}
      >
        Next page
      </button>
    </>
  )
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

  it('moves to the field when the edit button stays on the page', () => {
    render(<Labels />)
    press('Edit label')
    expect(screen.getByRole('textbox', { name: 'Label' })).toHaveFocus()
  })

  it('moves to the confirm button when it replaces the remove button', () => {
    render(<Labels />)
    press('Remove')
    expect(screen.getByRole('button', { name: 'Confirm' })).toHaveFocus()
  })

  it('returns to the pressed button once its request ends, or to the row when it is disabled', () => {
    render(<Labels />)
    press('Move up')
    screen.getByRole('button', { name: 'Move up' }).blur()
    fireEvent.click(screen.getByRole('button', { name: 'Finish' }))
    expect(screen.getByRole('button', { name: 'Move up' })).toHaveFocus()
    press('Move up')
    screen.getByRole('button', { name: 'Move up' }).blur()
    fireEvent.click(screen.getByRole('button', { name: 'Finish at the top' }))
    expect(screen.getByRole('button', { name: 'Edit label' })).toHaveFocus()
  })

  it('moves to the first row of the next page when the only loaded row went', () => {
    render(<Paged />)
    press('Remove a')
    expect(document.body).toHaveFocus()
    fireEvent.click(screen.getByRole('button', { name: 'Next page' }))
    expect(screen.getByRole('button', { name: 'Remove b' })).toHaveFocus()
  })

  it('leaves the focus alone when the person moved on before the next page came', () => {
    render(<Paged />)
    press('Remove a')
    press('Next page')
    expect(screen.getByRole('button', { name: 'Next page' })).toHaveFocus()
  })
})
