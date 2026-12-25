import { bloomValkeyClient } from '@data-stores/valkey'
import { invalidateThenRebuildBloom } from '@data-stores/valkey/bloom-invalidation-retry'
import { enqueueRebuildBloomFilter } from '@queues/bloom-filters/enqueues'
import type { RebuildBloomFilterData } from '@queues/bloom-filters/types'
import onError from '@modules/on-error'
import { invalidateBlocklistReadyMarker } from './bloom-generation.mts'
import { normalizeDomain } from './normalize-domain.mts'
import { unlinkReadyMarkerIfValue } from './ready-marker.mts'
import { enqueueRebuildBloomFilterBestEffort } from './rebuild-enqueue.mts'
import { isUnavailableLiveFilterKey } from './read-repair.mts'

type BlocklistFilterName = Extract<
  RebuildBloomFilterData['filter'],
  'url-blocklist' | 'email-blocklist'
>

// Parallel backend forks and the in-process bloom-filter worker share the global
// url-blocklist and email-blocklist keys. Callers that need a stable recovery
// observation pass a filter whose keys no other fork mutates.
export type BlocklistBloomAddTarget = {
  addOrThrow: (domains: string[]) => Promise<void>
  filter: BlocklistFilterName
  readyKey: string
}

export type BlocklistBloomFilterReadTarget = {
  readyKey: string
  liveKey: string
  existsIfReady: (readyKey: string, value: string) => Promise<boolean | null>
  repairUnavailableRead: () => Promise<void>
}

export async function addDomainsToBlocklistBloomFilter(
  domains: string[],
  target: BlocklistBloomAddTarget,
): Promise<void> {
  const validDomains = domains.flatMap(domain => {
    const normalized = normalizeDomain(domain)
    return normalized !== null ? [normalized] : []
  })

  try {
    await target.addOrThrow(validDomains)
  } catch (err) {
    reportError(err)
    await recoverBlocklistBloomFilterAfterAddFailure(target)
  }
}

export async function repairStaleBlocklistReadyMarker(input: {
  filter: BlocklistFilterName
  readyKey: string
  liveKey: string
}): Promise<void> {
  try {
    const readyValue = await bloomValkeyClient.get(input.readyKey)
    if (readyValue === null) return

    if (await isUnavailableLiveFilterKey(input.liveKey)) {
      void enqueueRebuildBloomFilterBestEffort(input.filter, () =>
        unlinkReadyMarkerIfValue(input.readyKey, readyValue),
      )
      await unlinkReadyMarkerIfValue(input.readyKey, readyValue)
    }
  } catch (err) {
    reportError(err)
  }
}

/**
 * Bump and unlink even with no ready marker: a running rebuild may have read before this domain was
 * committed. A failed bump or unlink is retried, and the rebuild is asked for once both succeed.
 */
async function recoverBlocklistBloomFilterAfterAddFailure(
  target: BlocklistBloomAddTarget,
): Promise<void> {
  await invalidateThenRebuildBloom({
    readyKey: target.readyKey,
    makeUnready: async () => {
      await invalidateBlocklistReadyMarker(target.filter, target.readyKey)
      return true
    },
    enqueueCoveringRebuild: async () => enqueueRebuildBloomFilter({ filter: target.filter }),
    onError: reportError,
  })
}

function reportError(err: unknown): void {
  onError(err instanceof Error ? err : new Error(String(err)))
}
