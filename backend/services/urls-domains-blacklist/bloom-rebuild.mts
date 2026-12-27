import { bloomValkeyClient } from '@data-stores/valkey/clients'
import { publishBloomReadyMarkersIfUnchanged } from 'valkyries/bloom-filter'
import { rebuildBloomFilterJobOptions } from '@queues/bloom-filters/config'
import { enqueueRebuildBloomFilter } from '@queues/bloom-filters/enqueues'
import {
  blocklistBloomGenerationAge,
  blocklistBloomGenerationKey,
  readBlocklistBloomGeneration,
  type BlocklistBloomFilterName,
} from './bloom-generation.mts'
import { newBloomReadyMarkerValue } from './ready-marker.mts'

/**
 * Stream the blocklist from the replica, then publish ready only when no change landed meanwhile.
 * The job's delay is what lets the replica receive the change that enqueued it. A change that joined
 * an already queued rebuild got only the rest of that delay, so the rebuild is queued again.
 */
export async function rebuildCurrentBlocklistBloomFilter(input: {
  filter: BlocklistBloomFilterName
  readyKey: string
  stream: () => Promise<void>
}): Promise<void> {
  // ast-grep-ignore: no-three-sequential-awaits -- the generation must be read before the stream starts and compared after it ends
  const generation = await readBlocklistBloomGeneration(input.filter)
  const { delay = 0 } = rebuildBloomFilterJobOptions({ filter: input.filter })
  if (blocklistBloomGenerationAge(generation) < delay) {
    await enqueueRebuildBloomFilter({ filter: input.filter })
    return
  }
  await input.stream()
  const published = await publishBloomReadyMarkersIfUnchanged({
    client: bloomValkeyClient,
    guardKey: blocklistBloomGenerationKey(input.filter),
    expected: generation,
    readyKeys: [input.readyKey],
    value: newBloomReadyMarkerValue(),
  })
  if (!published) await enqueueRebuildBloomFilter({ filter: input.filter })
}
