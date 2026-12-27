import { afterEach, describe, expect, it, vi } from 'vitest'
import { bloomValkeyClient } from '@data-stores/valkey/clients'
import { bloomFilterRebuildJobId } from '@queues/bloom-filters/config'
import { bloomFilters } from '@queues/bloom-filters/queues'
import { invalidateEmailBlocklistReadyMarker } from './email-bloom-filter.mts'
import { invalidateUrlBlocklistReadyMarker } from './bloom-filter.mts'
import { blocklistBloomGenerationKey, bumpBlocklistBloomGeneration } from './bloom-generation.mts'
import { blocklistBloomReadyKey } from './ready-marker.mts'
import { rebuildCurrentBlocklistBloomFilter } from './bloom-rebuild.mts'

const emailBlocklist = 'email-blocklist' as const
const emailPrimaryJobId = bloomFilterRebuildJobId(emailBlocklist)

async function removeQueuedRebuild(existing: unknown): Promise<void> {
  if (!existing) await (await bloomFilters.getJob(emailPrimaryJobId))?.remove()
}

/** Moves the clock past any delay, so the last change counts as old enough to read. */
function passReplicaDelay(): void {
  const later = Date.now() + 60 * 60 * 1000
  vi.spyOn(Date, 'now').mockReturnValue(later)
}

describe('blocklist bloom rebuild generation', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('waits another delay when a change joined the queued rebuild just before it ran', async () => {
    const existing = await bloomFilters.getJob(emailPrimaryJobId)
    const readyKey = `bloom-filter:email-blocklist:ready:joined-${crypto.randomUUID()}`
    const stream = vi.fn<() => Promise<void>>().mockResolvedValue(undefined)
    try {
      await bumpBlocklistBloomGeneration(emailBlocklist)
      await rebuildCurrentBlocklistBloomFilter({ filter: emailBlocklist, readyKey, stream })
      expect(stream).not.toHaveBeenCalled()
      await expect(bloomValkeyClient.get(readyKey)).resolves.toBeNull()
      expect(await bloomFilters.getJob(emailPrimaryJobId)).toBeTruthy()

      passReplicaDelay()
      await rebuildCurrentBlocklistBloomFilter({ filter: emailBlocklist, readyKey, stream })
      expect(stream).toHaveBeenCalledOnce()
    } finally {
      await bloomValkeyClient.unlink([readyKey])
      await removeQueuedRebuild(existing)
    }
  })

  it('withholds ready and queues another rebuild when the blocklist changes while streaming', async () => {
    const existing = await bloomFilters.getJob(emailPrimaryJobId)
    const readyKey = `bloom-filter:email-blocklist:ready:changed-${crypto.randomUUID()}`
    passReplicaDelay()
    try {
      await rebuildCurrentBlocklistBloomFilter({
        filter: emailBlocklist,
        readyKey,
        stream: () => bumpBlocklistBloomGeneration(emailBlocklist),
      })
      await expect(bloomValkeyClient.get(readyKey)).resolves.toBeNull()
      expect(await bloomFilters.getJob(emailPrimaryJobId)).toBeTruthy()
    } finally {
      await bloomValkeyClient.unlink([readyKey])
      await removeQueuedRebuild(existing)
    }
  })

  // The publish defaults to the cache client, which is a different Valkey in production.
  it('publishes the ready marker on the Bloom client', async () => {
    const readyKey = `bloom-filter:email-blocklist:ready:client-${crypto.randomUUID()}`
    const script = vi.spyOn(bloomValkeyClient, 'invokeScript')
    try {
      await bumpBlocklistBloomGeneration(emailBlocklist)
      passReplicaDelay()
      await rebuildCurrentBlocklistBloomFilter({
        filter: emailBlocklist,
        readyKey,
        stream: async () => undefined,
      })
      expect(script.mock.calls.map(([, options]) => options?.keys)).toContainEqual([
        blocklistBloomGenerationKey(emailBlocklist),
        readyKey,
      ])
    } finally {
      await bloomValkeyClient.unlink([readyKey])
    }
  })

  it('removes the ready marker when the generation bump fails', async () => {
    const bump = vi.spyOn(bloomValkeyClient, 'set').mockRejectedValue(new Error('bump failed'))
    const unlink = vi.spyOn(bloomValkeyClient, 'unlink').mockResolvedValue(1)

    await expect(invalidateUrlBlocklistReadyMarker()).rejects.toThrow('bump failed')
    await expect(invalidateEmailBlocklistReadyMarker()).rejects.toThrow('bump failed')
    expect(bump).toHaveBeenCalledTimes(2)
    expect(unlink.mock.calls.map(([keys]) => keys)).toEqual([
      [blocklistBloomReadyKey('url-blocklist')],
      [blocklistBloomReadyKey('email-blocklist')],
    ])
    const [urlBump, emailBump] = bump.mock.invocationCallOrder
    const [urlUnlink, emailUnlink] = unlink.mock.invocationCallOrder
    expect(urlBump).toBeLessThan(urlUnlink!)
    expect(urlUnlink).toBeLessThan(emailBump!)
    expect(emailBump).toBeLessThan(emailUnlink!)
  })
})
