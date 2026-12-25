import { act, fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { BusyButtonFocus } from './busy-button-focus'

function Page({ busy }: { busy: boolean }) {
  return (
    <>
      <BusyButtonFocus />
      <button
        type='button'
        disabled={busy}
      >
        Save
      </button>
      <button type='button'>Other</button>
    </>
  )
}

/** jsdom keeps the focus on a button that gets disabled. A browser drops it, so the test does too. */
async function runRequest(rerender: (ui: React.ReactElement) => void, during?: () => unknown) {
  rerender(<Page busy />)
  screen.getByText('Save').blur()
  during?.()
  // The observer reports in a microtask, which an async act waits for.
  await act(async () => rerender(<Page busy={false} />))
}

describe('BusyButtonFocus', () => {
  it('returns the focus to the button pressed by keyboard once it is enabled again', async () => {
    const { rerender } = render(<Page busy={false} />)
    const save = screen.getByText('Save')
    save.focus()
    fireEvent.keyDown(save, { key: 'Enter' })
    await runRequest(rerender, () => expect(save).not.toHaveFocus())
    expect(save).toHaveFocus()
  })

  it('leaves the focus where the person moved it during the request', async () => {
    const { rerender } = render(<Page busy={false} />)
    const save = screen.getByText('Save')
    save.focus()
    fireEvent.keyDown(save, { key: 'Enter' })
    await runRequest(rerender, () => screen.getByText('Other').focus())
    expect(screen.getByText('Other')).toHaveFocus()
  })

  it('does not focus a button that was pressed with a pointer', async () => {
    const { rerender } = render(<Page busy={false} />)
    const save = screen.getByText('Save')
    fireEvent.keyDown(save, { key: 'Tab' })
    fireEvent.pointerDown(save)
    save.focus()
    await runRequest(rerender)
    expect(save).not.toHaveFocus()
  })

  it('does not focus a clicked button when a scroll key is pressed during the request', async () => {
    const { rerender } = render(<Page busy={false} />)
    const save = screen.getByText('Save')
    fireEvent.pointerDown(save)
    save.focus()
    await runRequest(rerender, () => fireEvent.keyDown(document.body, { key: 'PageDown' }))
    expect(save).not.toHaveFocus()
  })

  it('returns the focus to a button that its fieldset disabled', async () => {
    const form = (busy: boolean) => (
      <>
        <BusyButtonFocus />
        <fieldset disabled={busy}>
          <button type='button'>Run</button>
        </fieldset>
      </>
    )
    const { rerender } = render(form(false))
    const run = screen.getByText('Run')
    run.focus()
    fireEvent.keyDown(run, { key: 'Enter' })
    rerender(form(true))
    run.blur()
    expect(run).not.toHaveFocus()
    await act(async () => rerender(form(false)))
    expect(run).toHaveFocus()
  })

  it.each(['listbox', 'menu'])(
    'returns the focus to the button of a %s whose choice disabled it',
    async role => {
      const form = ({ open = false, busy = false }) => (
        <>
          <BusyButtonFocus />
          <button
            type='button'
            aria-controls={open ? 'choices' : undefined}
            disabled={busy}
          >
            Audience
          </button>
          {open && (
            <div
              id='choices'
              role={role}
              tabIndex={-1}
            >
              <button type='button'>Followers</button>
            </div>
          )}
        </>
      )
      const { rerender } = render(form({ open: true }))
      const choice = screen.getByText('Followers')
      choice.focus()
      fireEvent.keyDown(choice, { key: 'Enter' })
      rerender(form({ busy: true }))
      expect(document.body).toHaveFocus()
      await act(async () => rerender(form({})))
      expect(screen.getByText('Audience')).toHaveFocus()
    },
  )
})
