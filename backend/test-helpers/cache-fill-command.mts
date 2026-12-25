import type { cacheValkeyClient } from '@data-stores/valkey/clients'
import { isUUID } from '@modules/utils'

type ScriptOptions = Parameters<typeof cacheValkeyClient.invokeScript>[1]

/**
 * Whether a cache script call writes one entry at `physicalKey`. A read sends one argument. A
 * delete sends as many as a write, but its last one is a bare UUID token instead of a stored value.
 */
export function isCacheFillCommand(options: ScriptOptions, physicalKey: string): boolean {
  const { keys = [], args = [] } = options ?? {}
  return (
    keys.length === 2 &&
    String(keys[0]) === physicalKey &&
    args.length === 3 &&
    String(args[0]) === '1' &&
    !isUUID(String(args[2]))
  )
}
