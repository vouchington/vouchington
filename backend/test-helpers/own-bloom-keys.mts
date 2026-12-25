import { randomUUID } from 'node:crypto'
import { onTestFinished, vi } from 'vitest'
import { bloomValkeyClient } from '@data-stores/valkey'
import { suppressedError } from './suppressed-error.mts'

const PREFIX = 'bloom-filter:'

/**
 * Give one test its own copy of every `bloom-filter:*` key: the entity, API key and embedding
 * filters are shared by every test process, so a real rebuild of them here would race the others.
 * Also holds a rebuild just before its swap, makes a filter add fail, and fails every unlink.
 */
export function useOwnBloomKeys() {
  const namespace = `${PREFIX}test-${randomUUID()}:`
  const owned = new Set<string>()
  const holds: { reached: () => void; released: Promise<void> }[] = []
  let failAdd = false
  let unlinkDown = false

  function own<Key>(key: Key): Key {
    if (typeof key !== 'string' || !key.startsWith(PREFIX)) return key
    const moved = namespace + key.slice(PREFIX.length)
    owned.add(moved)
    return moved as Key
  }

  const client = bloomValkeyClient
  const { invokeScript, customCommand, rename, unlink, set, get, expire } = client
  const spies = [
    vi.spyOn(client, 'invokeScript').mockImplementation(async (script, options) => {
      const keys = options?.keys?.map(own)
      // Only the add script writes a live filter and its building key together.
      if (failAdd && keys?.length === 2 && String(keys[1]).endsWith(':building')) {
        failAdd = false
        throw suppressedError('failed Bloom add')
      }
      return Reflect.apply(invokeScript, client, [script, { ...options, keys }])
    }),
    vi.spyOn(client, 'customCommand').mockImplementation(async (args, options) => {
      return Reflect.apply(customCommand, client, [args.map(own), options])
    }),
    vi.spyOn(client, 'rename').mockImplementation(async (key, newKey) => {
      const hold = holds.shift()
      hold?.reached()
      await hold?.released
      return Reflect.apply(rename, client, [own(key), own(newKey)])
    }),
    vi.spyOn(client, 'unlink').mockImplementation(async keys => {
      if (unlinkDown) throw suppressedError('Valkey unreachable')
      return Reflect.apply(unlink, client, [keys.map(own)])
    }),
    vi.spyOn(client, 'set').mockImplementation(async (key, value, options) => {
      return Reflect.apply(set, client, [own(key), value, options])
    }),
    vi.spyOn(client, 'get').mockImplementation(async (key, options) => {
      return Reflect.apply(get, client, [own(key), options])
    }),
    vi.spyOn(client, 'expire').mockImplementation(async (key, seconds, options) => {
      return Reflect.apply(expire, client, [own(key), seconds, options])
    }),
  ]
  onTestFinished(async () => {
    unlinkDown = false
    for (const spy of spies) spy.mockRestore()
    if (owned.size > 0) await client.unlink([...owned])
  })

  return {
    failNextAdd(): void {
      failAdd = true
    },
    setUnlinkDown(down: boolean): void {
      unlinkDown = down
    },
    /** Holds the next rebuild that has not been claimed by an earlier call, before its swap. */
    holdNextSwap() {
      const reached = Promise.withResolvers<void>()
      const released = Promise.withResolvers<void>()
      holds.push({ reached: reached.resolve, released: released.promise })
      // A test that fails early must not leave the rebuild job waiting.
      onTestFinished(() => released.resolve())
      return { reached: reached.promise, release: () => released.resolve() }
    },
  }
}
