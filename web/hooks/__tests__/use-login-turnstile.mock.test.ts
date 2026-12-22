import { describe, it, expect, vi, afterEach } from 'vitest'
import { createElement } from 'react'
import { renderHook } from '@testing-library/react'
import {
  TurnstileAlwaysApproveProvider,
  TURNSTILE_ALWAYS_APPROVE_TOKEN,
} from '@/hooks/use-turnstile-always-approve'

vi.mock(import('@/hooks/use-turnstile-action'), () => ({
  useTurnstileAction: () => ({ ref: () => {}, reset: () => {}, isError: false }),
}))

import { useLoginTurnstile } from '@/hooks/use-login-turnstile'

describe('useLoginTurnstile', () => {
  afterEach(() => {
    vi.clearAllMocks()
  })

  it('keeps a dummy token when always-approve is on', () => {
    const { result } = renderHook(() => useLoginTurnstile({}), {
      wrapper: ({ children }) =>
        createElement(TurnstileAlwaysApproveProvider, { value: true }, children),
    })
    expect(result.current.alwaysApprove).toBe(true)
    expect(result.current.token).toBe(TURNSTILE_ALWAYS_APPROVE_TOKEN)
    result.current.reset()
    expect(result.current.token).toBe(TURNSTILE_ALWAYS_APPROVE_TOKEN)
  })
})
