import {
  createContext,
  createElement,
  forwardRef,
  type ComponentType,
  type InputHTMLAttributes,
  type ReactNode,
} from 'react'

type InputOtpProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'onChange' | 'pattern'> & {
  children?: ReactNode
  onChange?: (value: string) => void
  containerClassName?: string
  pattern?: string | RegExp
}

const SLOT_COUNT = 8

/**
 * Factory for `vi.mock(import('input-otp'), inputOtpMockFactory)`. The real library schedules a
 * password-manager timeout that can fire after jsdom teardown ("window is not defined"); this
 * renders a plain text input that forwards `onChange(value)` instead.
 */
export function inputOtpMockFactory() {
  const OTPInputContext = createContext({
    slots: Array.from({ length: SLOT_COUNT }, () => ({
      char: '',
      hasFakeCaret: false,
      isActive: false,
    })),
  })
  const OTPInput = forwardRef<HTMLInputElement, InputOtpProps>(function OTPInputMock(
    { children, maxLength, onChange, containerClassName, pattern, ...rest },
    ref,
  ) {
    const source = pattern instanceof RegExp ? pattern.source : pattern
    return createElement(
      'div',
      { 'data-input-otp': true, maxLength, className: containerClassName },
      createElement('input', {
        type: 'text',
        maxLength,
        ref,
        onChange: (event: { target: { value: string } }) => onChange?.(event.target.value),
        pattern: source,
        ...rest,
      }),
      children,
    )
  }) as ComponentType<InputOtpProps>
  OTPInput.displayName = 'OTPInput'
  return {
    OTPInput,
    OTPInputContext,
    REGEXP_ONLY_DIGITS: /^\d*$/,
    REGEXP_ONLY_DIGITS_AND_CHARS: /^[a-zA-Z0-9]*$/,
  }
}
