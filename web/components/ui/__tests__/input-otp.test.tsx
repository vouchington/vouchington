import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { InputOTP } from '../input-otp'

describe('InputOTP', () => {
  // On iOS, input-otp writes the pasted text itself from its own paste handler on the input.
  it('keeps a paste from the input only while the field is read-only', () => {
    const onPaste = vi.fn<() => void>()
    const field = (readOnly: boolean) => (
      <InputOTP
        aria-label='Code'
        maxLength={6}
        readOnly={readOnly}
        onPaste={onPaste}
      >
        <span />
      </InputOTP>
    )
    const { rerender } = render(field(true))
    const input = screen.getByLabelText('Code')

    expect(fireEvent.paste(input)).toBe(false)
    expect(onPaste).not.toHaveBeenCalled()

    rerender(field(false))
    expect(fireEvent.paste(input)).toBe(true)
    expect(onPaste).toHaveBeenCalledOnce()
  })
})
