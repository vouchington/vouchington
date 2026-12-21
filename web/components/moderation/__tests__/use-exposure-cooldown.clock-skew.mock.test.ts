import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { mockGetExposureState, mockRecordMediaReveal, mockOnError } = vi.hoisted(() => ({
  mockGetExposureState: vi.fn<VitestLooseMock>(),
  mockRecordMediaReveal: vi.fn<VitestLooseMock>(),
  mockOnError: vi.fn<VitestLooseMock>(),
}))

vi.mock(import('@/lib/api/client/moderation-exposure'), () => ({
  getExposureState: mockGetExposureState,
  recordMediaReveal: mockRecordMediaReveal,
}))

vi.mock(import('@/lib/on-error'), () => ({ default: mockOnError }))

import { useExposureCooldown } from '../use-exposure-cooldown'

const neutralExposure = {
  count: 0,
  count_capped: false,
  threshold: 10,
  in_cooldown: false,
  cooldown_ends_at: null,
}
const serverCooldown = {
  count: 10,
  count_capped: false,
  threshold: 10,
  in_cooldown: true,
  cooldown_ends_at: '2026-01-01T00:01:00Z',
}

describe('useExposureCooldown clock skew', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-01-01T00:05:00Z'))
    mockGetExposureState.mockReset()
    mockRecordMediaReveal.mockReset()
    mockOnError.mockReset()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('requires another acknowledgment when the server still reports cooldown', async () => {
    mockGetExposureState
      .mockResolvedValueOnce({ exposure: serverCooldown })
      .mockResolvedValueOnce({ exposure: serverCooldown })
      .mockResolvedValueOnce({ exposure: neutralExposure })

    const { result } = renderHook(() => useExposureCooldown())
    await act(async () => {
      await Promise.resolve()
      await Promise.resolve()
    })

    await act(async () => {
      result.current.dismissBreakPrompt()
    })
    expect(result.current.revealBlocked).toBe(true)
    expect(result.current.showBreakPrompt).toBe(true)

    await act(() => vi.advanceTimersByTimeAsync(60_000))
    expect(mockGetExposureState).toHaveBeenCalledTimes(2)

    await act(async () => {
      result.current.dismissBreakPrompt()
    })
    expect(mockGetExposureState).toHaveBeenCalledTimes(3)
    expect(result.current.exposureState).toEqual(neutralExposure)
    expect(result.current.revealBlocked).toBe(false)
  })
})
