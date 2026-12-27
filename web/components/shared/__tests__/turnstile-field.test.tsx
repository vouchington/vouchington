import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, act, fireEvent, waitFor } from '@testing-library/react'
import { userEvent } from 'storybook/test'
import { TurnstileField } from '@/components/shared/turnstile-field'

describe('TurnstileField', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('offers a manual retry after a silent stall and clears it on success', () => {
    vi.useFakeTimers()
    const reset = vi.fn<() => void>()
    const turnstile = {
      alwaysApprove: false,
      token: null,
      reset,
      containerRef: () => {},
      isError: false,
    }
    const view = render(<TurnstileField turnstile={turnstile} />)
    act(() => {
      vi.advanceTimersByTime(8000)
    })
    expect(reset).not.toHaveBeenCalled()
    const retry = screen.getByRole('button', { name: 'Try again' })
    expect(retry).toHaveAttribute('type', 'button')
    fireEvent.click(retry)
    expect(reset).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('status')).toBeNull()
    act(() => {
      vi.advanceTimersByTime(16000)
    })
    expect(screen.getByRole('status')).toBeVisible()
    expect(reset).toHaveBeenCalledTimes(1)
    view.rerender(<TurnstileField turnstile={{ ...turnstile, token: 'ready' }} />)
    expect(screen.queryByRole('status')).toBeNull()
  })

  it.each([true, false])('returns focus on success only if retry has focus (%s)', async stays => {
    const turnstile = {
      alwaysApprove: false,
      reset: () => {},
      containerRef: () => {},
      isError: true,
    }
    function form(token: string | null) {
      return (
        <form>
          <TurnstileField turnstile={{ ...turnstile, token }} />
          <input />
        </form>
      )
    }
    const view = render(form(null))
    await userEvent.tab()
    expect(screen.getByRole('button')).toHaveFocus()
    if (!stays) await userEvent.tab()
    view.rerender(form('ready'))
    const target = stays
      ? view.container.querySelector('[data-turnstile-field]')
      : screen.getByRole('textbox')
    await waitFor(() => expect(target).toHaveFocus())
  })

  it('renders the widget container', () => {
    const { container } = render(
      <TurnstileField
        turnstile={{
          alwaysApprove: false,
          token: null,
          reset: () => {},
          containerRef: () => {},
          isError: false,
        }}
      />,
    )
    expect(container.querySelector('[data-pw="turnstile-container"]')).not.toBeNull()
    expect(screen.queryByText(/verification is still pending/i)).toBeNull()
  })

  it('renders nothing when always-approve is active', () => {
    const { container } = render(
      <TurnstileField
        turnstile={{
          token: null,
          reset: () => {},
          containerRef: () => {},
          isError: false,
          alwaysApprove: true,
        }}
      />,
    )
    expect(container.querySelector('[data-pw="turnstile-container"]')).toBeNull()
  })

  it('renders an error message when the widget fails to load', () => {
    const { container } = render(
      <TurnstileField
        turnstile={{
          alwaysApprove: false,
          token: null,
          reset: () => {},
          containerRef: () => {},
          isError: true,
        }}
      />,
    )
    expect(container.querySelector('[data-pw="turnstile-container"]')).not.toBeNull()
    expect(screen.getByText(/verification is still pending/i)).toBeInTheDocument()
  })
})
