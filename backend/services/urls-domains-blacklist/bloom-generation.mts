import { randomUUID } from 'node:crypto'
import { bloomValkeyClient } from '@data-stores/valkey/clients'

export type BlocklistBloomFilterName = 'url-blocklist' | 'email-blocklist'

const absentGeneration = '0'

export function blocklistBloomGenerationKey(filter: BlocklistBloomFilterName): string {
  return `bloom-filter:${filter}:generation`
}

/** A new random value, so a rebuild that started before this change cannot publish. */
export async function bumpBlocklistBloomGeneration(
  filter: BlocklistBloomFilterName,
): Promise<void> {
  await bloomValkeyClient.set(blocklistBloomGenerationKey(filter), randomUUID())
}

/** Unlink the ready marker after the bump, including when the bump throws. */
export async function invalidateBlocklistReadyMarker(
  filter: BlocklistBloomFilterName,
  readyKey: string,
): Promise<number> {
  let removed: number
  try {
    await bumpBlocklistBloomGeneration(filter)
  } finally {
    removed = await bloomValkeyClient.unlink([readyKey])
  }
  return removed
}

export async function readBlocklistBloomGeneration(
  filter: BlocklistBloomFilterName,
): Promise<string> {
  const value = await bloomValkeyClient.get(blocklistBloomGenerationKey(filter))
  return value === null ? absentGeneration : value.toString()
}
