import { primaryCacheValkeyClient } from '@data-stores/valkey/clients'
import { runWithRequestContext } from '@modules/utils/request-context'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  advanceAnonymousCacheGeneration,
  getAnonymousCacheGeneration,
} from './anonymous-cache-generation.mts'

describe('anonymous cache generation request memo', () => {
  beforeEach(async () => {
    await getAnonymousCacheGeneration()
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('reads Valkey once for sequential calls in the same request', async () => {
    const getSpy = vi.spyOn(primaryCacheValkeyClient, 'get')

    await runWithRequestContext(async () => {
      const first = await getAnonymousCacheGeneration()
      const second = await getAnonymousCacheGeneration()
      expect(second).toBe(first)
    })

    expect(getSpy).toHaveBeenCalledTimes(1)
  })

  it('shares one in-flight Valkey read for concurrent calls in the same request', async () => {
    const getSpy = vi.spyOn(primaryCacheValkeyClient, 'get')

    await runWithRequestContext(async () => {
      const [first, second] = await Promise.all([
        getAnonymousCacheGeneration(),
        getAnonymousCacheGeneration(),
      ])
      expect(second).toBe(first)
    })

    expect(getSpy).toHaveBeenCalledTimes(1)
  })

  it('sees the new generation in a request that starts after an advance', async () => {
    const before = await runWithRequestContext(() => getAnonymousCacheGeneration())
    await advanceAnonymousCacheGeneration()
    const after = await runWithRequestContext(() => getAnonymousCacheGeneration())

    expect(after).not.toBe(before)
  })

  it('clears the current request memo when that request advances the generation', async () => {
    await runWithRequestContext(async () => {
      const before = await getAnonymousCacheGeneration()
      await advanceAnonymousCacheGeneration()
      const after = await getAnonymousCacheGeneration()
      expect(after).not.toBe(before)
    })
  })

  it('reads Valkey on every call outside a request context', async () => {
    const getSpy = vi.spyOn(primaryCacheValkeyClient, 'get')

    await getAnonymousCacheGeneration()
    await getAnonymousCacheGeneration()

    expect(getSpy).toHaveBeenCalledTimes(2)
  })

  it('evicts a rejected read so a later call in the same request retries Valkey', async () => {
    const getSpy = vi
      .spyOn(primaryCacheValkeyClient, 'get')
      .mockRejectedValueOnce(new Error('valkey unavailable'))

    await runWithRequestContext(async () => {
      await expect(getAnonymousCacheGeneration()).rejects.toThrow('valkey unavailable')
      const retried = await getAnonymousCacheGeneration()
      expect(retried).toBeTruthy()
    })

    expect(getSpy).toHaveBeenCalledTimes(2)
  })
})
