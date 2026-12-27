import { act, renderHook } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { useAddOnce } from './use-add-once'

type Attempt = { body: string; key: string }

/** Records each attempt; the reply to a body listed in `lost` fails once. */
function renderAddOnce(lost: string[]) {
  const attempts: Attempt[] = []
  const { result } = renderHook(() =>
    useAddOnce(async (body: string, key: string) => {
      attempts.push({ body, key })
      const index = lost.indexOf(body)
      if (index === -1) return
      lost.splice(index, 1)
      throw new Error('timed out')
    }),
  )
  const add = (body: string) =>
    act(async () => {
      await result.current(body).catch(() => {})
    })
  return { add, attempts }
}

describe('useAddOnce', () => {
  it('reuses the key after a lost reply and takes a new one after a successful add', async () => {
    const { add, attempts } = renderAddOnce(['card A'])
    await add('card A')
    await add('card A')
    await add('card A')

    expect(attempts).toHaveLength(3)
    expect(attempts[1]).toEqual(attempts[0])
    expect(attempts[2]?.key).not.toBe(attempts[0]?.key)
  })

  it('drops a failed key once another entry is added', async () => {
    const { add, attempts } = renderAddOnce(['card A'])
    await add('card A')
    await add('card B')
    await add('card A')

    expect(new Set(attempts.map(attempt => attempt.key)).size).toBe(3)
  })

  it('takes a new key when the page is opened again', async () => {
    const before = renderAddOnce(['card A'])
    await before.add('card A')
    const after = renderAddOnce([])
    await after.add('card A')

    expect(after.attempts[0]?.key).not.toBe(before.attempts[0]?.key)
  })

  it('keeps the newer key when an earlier send finishes late', async () => {
    const earlier = Promise.withResolvers<string>()
    const send = vi
      .fn<(text: string, key: string) => Promise<string>>()
      .mockReturnValueOnce(earlier.promise)
      .mockRejectedValueOnce(new Error('timed out'))
      .mockResolvedValue('stored')
    const { result } = renderHook(() => useAddOnce(send))
    const pending = result.current('first')
    await expect(result.current('second')).rejects.toThrow('timed out')
    earlier.resolve('stored')
    await pending
    await expect(result.current('second')).resolves.toBe('stored')
    expect(send.mock.calls[2]).toEqual(send.mock.calls[1])
  })
})
