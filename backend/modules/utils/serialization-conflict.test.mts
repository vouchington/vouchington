import { describe, expect, it } from 'vitest'
import { conflictOnSerializationFailure } from './serialization-conflict.mts'

describe('conflictOnSerializationFailure', () => {
  it('preserves an unrelated transaction error', async () => {
    const original = new Error('Write failed')
    await expect(conflictOnSerializationFailure(() => Promise.reject(original))).rejects.toBe(
      original,
    )
  })
})
