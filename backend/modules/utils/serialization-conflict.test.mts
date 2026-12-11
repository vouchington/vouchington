import { describe, expect, it, vi } from 'vitest'
import { retrySerializationFailureOnce } from './serialization-conflict.mts'

describe('retrySerializationFailureOnce', () => {
  it('retries one failed transaction after a serialization conflict', async () => {
    const conflict = Object.assign(new Error('Serialization failure'), { code: '40001' })
    const work = vi.fn<() => Promise<string>>()
    work.mockRejectedValueOnce(conflict).mockResolvedValueOnce('committed')

    await expect(retrySerializationFailureOnce(work, true)).resolves.toBe('committed')
    expect(work).toHaveBeenCalledTimes(2)
  })

  it.each([
    { retriesEnabled: false, code: '40001', attempts: 1 },
    { retriesEnabled: true, code: '40001', attempts: 2 },
    { retriesEnabled: true, code: '23503', attempts: 1 },
  ])(
    'propagates $code after $attempts failed transaction attempts',
    async ({ retriesEnabled, code, attempts }) => {
      const error = Object.assign(new Error('Transaction failed'), { code })
      const work = vi.fn<() => Promise<string>>().mockRejectedValue(error)

      await expect(retrySerializationFailureOnce(work, retriesEnabled)).rejects.toBe(error)
      expect(work).toHaveBeenCalledTimes(attempts)
    },
  )
})
