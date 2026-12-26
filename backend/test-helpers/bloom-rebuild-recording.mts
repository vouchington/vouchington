import type { Buffer } from 'node:buffer'
import { vi } from 'vitest'
import { read } from '@data-stores/psql'
import { bloomValkeyClient } from '@data-stores/valkey'
import { bloomRebuildTokenKey } from 'valkyries/bloom-filter'
import { withTrackedPostgresCheckouts } from './postgres-checkouts.mts'

export type BloomRebuildStep = {
  /** `rename` is the script that swaps the building filter in as the live one. */
  command: 'reserve' | 'add' | 'rename' | 'discard' | 'ready'
  /** PostgreSQL connections the rebuild held when it issued the command. */
  held: number
  /** PostgreSQL checkouts the rebuild had made before the command. */
  checkouts: number
  keys: string[]
}

/**
 * Record what one Bloom filter rebuild sends to Valkey, and keep those commands off the server:
 * the entity, API key and embedding filters are shared by every test process, so a real rebuild
 * here would race the others. Commands for other keys run for real. A command for the building key
 * that is not recognized throws, so it cannot reach the shared filter.
 */
export async function withRecordedBloomRebuild<T>(
  target: { name: string; readyKey: string },
  operation: (steps: BloomRebuildStep[]) => Promise<T>,
): Promise<T> {
  const liveKey = `bloom-filter:${target.name}`
  const buildingKey = `${liveKey}:building`
  return withTrackedPostgresCheckouts(async checkouts => {
    const steps: BloomRebuildStep[] = []
    const record = (command: BloomRebuildStep['command'], keys: string[] = []) => {
      steps.push({ command, keys, held: checkouts.held(), checkouts: checkouts.total() })
      return 'OK' as const
    }
    const client = bloomValkeyClient
    const { invokeScript, customCommand, unlink, set } = client
    const spies = [
      vi.spyOn(client, 'invokeScript').mockImplementation(async (script, options) => {
        if (options?.keys?.[0] === buildingKey) {
          if (options.keys.length === 1) return record('reserve')
          if (options.keys[1] === liveKey) return record('rename')
          throw new Error(`unrecorded Bloom rebuild script for ${buildingKey}`)
        }
        // The publish script's keys are the rebuild token and then the ready marker.
        if (options?.keys?.[1] === target.readyKey) {
          record('ready')
          return 1
        }
        return Reflect.apply(invokeScript, client, [script, options])
      }),
      vi.spyOn(client, 'customCommand').mockImplementation(async (args, options) => {
        const [command, key, ...rest] = args as Array<string | Buffer>
        if (key === buildingKey) {
          // BF.INSERT <key> NOCREATE ITEMS <item>...
          if (command === 'BF.INSERT') return record('add', rest.slice(2).map(String))
          throw new Error(`unrecorded Bloom rebuild command ${String(command)} for ${buildingKey}`)
        }
        return Reflect.apply(customCommand, client, [args, options])
      }),
      vi.spyOn(client, 'unlink').mockImplementation(async keys => {
        if (keys.includes(buildingKey)) {
          record('discard')
          return 1
        }
        return Reflect.apply(unlink, client, [keys])
      }),
      vi.spyOn(client, 'set').mockImplementation(async (key, value, options) => {
        // Keeps the shared filter's rebuild token as it was.
        if (key === bloomRebuildTokenKey(target.readyKey)) return 'OK'
        return Reflect.apply(set, client, [key, value, options])
      }),
    ]
    try {
      return await operation(steps)
    } finally {
      for (const spy of spies) spy.mockRestore()
    }
  })
}

/** The recorded keys that are among `candidates`, sorted, so rows of other tests are ignored. */
export function recordedBloomKeys(steps: BloomRebuildStep[], candidates: string[]): string[] {
  const wanted = new Set(candidates)
  return steps.flatMap(step => step.keys.filter(key => wanted.has(key))).toSorted()
}

export type BloomTestSource =
  | 'posts'
  | 'topics'
  | 'users'
  | 'communities'
  | 'rss_feed_items'
  | 'api_keys'
  | 'embeddings'

/** A small page size that still walks a full shared table in about 200 pages. */
export async function readBloomTestPageSize(source: BloomTestSource): Promise<number> {
  const { rows } = await read<{ count: number }>(rowCountStatement(source), [])
  return Math.max(2, Math.ceil((rows[0]?.count ?? 0) / 200))
}

function rowCountStatement(source: BloomTestSource): string {
  switch (source) {
    case 'posts':
      return '/* countBloomTestPosts */ SELECT COUNT(*)::int AS count FROM posts'
    case 'topics':
      return '/* countBloomTestTopicAliases */ SELECT COUNT(*)::int AS count FROM topic_aliases'
    case 'users':
      return '/* countBloomTestUsers */ SELECT COUNT(*)::int AS count FROM users'
    case 'communities':
      return '/* countBloomTestCommunities */ SELECT COUNT(*)::int AS count FROM communities'
    case 'rss_feed_items':
      return '/* countBloomTestRssFeedItems */ SELECT COUNT(*)::int AS count FROM rss_feed_items'
    case 'api_keys':
      return '/* countBloomTestApiKeys */ SELECT COUNT(*)::int AS count FROM api_keys'
    case 'embeddings':
      return '/* countBloomTestEmbeddings */ SELECT COUNT(*)::int AS count FROM gemini_embedding_2_embeddings'
  }
}
