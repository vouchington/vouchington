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
async function runRequest(rerender: (ui: React.ReactElement) => void, during?: () => void) {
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
    fireEvent.pointerDown(save)
    save.focus()
    await runRequest(rerender)
    expect(save).not.toHaveFocus()
  })
})
