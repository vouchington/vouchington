import { renderHook } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { useSendMessageOnce } from './use-send-message-once'

function failOnce() {
  return vi
    .fn<(idempotencyKey: string) => Promise<string>>()
    .mockRejectedValueOnce(new Error('timed out'))
    .mockResolvedValue('stored')
}

describe('useSendMessageOnce', () => {
  it('reuses the key after a failed send and takes a new one after a successful send', async () => {
    const send = failOnce()
    const { result } = renderHook(() => useSendMessageOnce())

    await expect(result.current('ok', send)).rejects.toThrow('timed out')
    await expect(result.current('ok', send)).resolves.toBe('stored')
    await result.current('ok', send)

    const [failed, resent, later] = send.mock.calls
    expect(resent).toEqual(failed)
    expect(later).not.toEqual(failed)
  })

  it('takes a new key for a failed text once another text was sent', async () => {
    const send = failOnce()
    const { result } = renderHook(() => useSendMessageOnce())

    await expect(result.current('yes', send)).rejects.toThrow('timed out')
    await result.current('On my way', send)
    await result.current('yes', send)

    const [failed, , later] = send.mock.calls
    expect(later).not.toEqual(failed)
  })

  it('takes a new key for the same text once the form was left and opened again', async () => {
    const send = failOnce()
    const left = renderHook(() => useSendMessageOnce())
    await expect(left.result.current('ok', send)).rejects.toThrow('timed out')
    left.unmount()

    const reopened = renderHook(() => useSendMessageOnce())
    await reopened.result.current('ok', send)

    const [failed, later] = send.mock.calls
    expect(later).not.toEqual(failed)
  })
})
