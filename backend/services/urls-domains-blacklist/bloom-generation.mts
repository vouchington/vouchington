import { randomUUID } from 'node:crypto'
import { bloomValkeyClient } from '@data-stores/valkey/clients'

export type BlocklistBloomFilterName = 'url-blocklist' | 'email-blocklist'

const absentGeneration = '0'

export function blocklistBloomGenerationKey(filter: BlocklistBloomFilterName): string {
  return `bloom-filter:${filter}:generation`
}

/**
 * Record a change: its time, and a random value so that a rebuild which started before it cannot
 * publish.
 */
export async function bumpBlocklistBloomGeneration(
  filter: BlocklistBloomFilterName,
): Promise<void> {
  await bloomValkeyClient.set(blocklistBloomGenerationKey(filter), `${Date.now()}:${randomUUID()}`)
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

/** Milliseconds since the change that this generation records. */
export function blocklistBloomGenerationAge(generation: string): number {
  return Date.now() - Number.parseInt(generation, 10)
}
