import '@data-stores/valkey-core/app-integration'

import { randomUUID } from 'node:crypto'
import { TimeUnit } from '@valkey/valkey-glide'
import { invalidateThenRebuildBloom } from './bloom-invalidation-retry.mts'
import { bloomValkeyClient } from './clients.mts'
import { loadScript, registerScript } from './scripts.mts'

const publishBloomReadyMarkersScript = registerScript(
  loadScript('publish-bloom-ready-markers-if-unchanged.lua', import.meta.url),
)

// Longer than any rebuild can run. It only bounds the token a dead rebuild leaves behind.
const REBUILD_TOKEN_TTL_SECONDS = 60 * 60 * 24 * 7

export function bloomRebuildTokenKey(readyKey: string): string {
  return `${readyKey}:rebuild-token`
}

export async function publishBloomReadyMarkersIfUnchanged(input: {
  guardKey: string
  expected: string
  readyKeys: string[]
  value: string
  ttlSeconds?: number
  unlinkGuard?: boolean
}): Promise<boolean> {
  const published = await bloomValkeyClient.invokeScript(publishBloomReadyMarkersScript, {
    keys: [input.guardKey, ...input.readyKeys],
    args: [
      input.expected,
      input.value,
      String(input.ttlSeconds ?? 0),
      input.unlinkGuard ? '1' : '0',
    ],
  })
  return Number(published) === 1
}

/**
 * Publish the ready markers of a rebuilt filter only if no add failed while it was built. The token
 * is stored before the source is read, and a failed add unlinks it. When the markers cannot be
 * published, another rebuild is asked for.
 */
export async function publishBloomReadyAfterRebuild(input: {
  tokenKey: string
  readyKeys: string[]
  value: string
  ttlSeconds?: number
  rebuild: () => Promise<unknown>
  enqueueCoveringRebuild: () => Promise<unknown>
}): Promise<void> {
  const token = randomUUID()
  // ast-grep-ignore: no-three-sequential-awaits -- the token must be stored before the source is read, and the markers published only after the rebuild that read it
  await bloomValkeyClient.set(input.tokenKey, token, {
    expiry: { type: TimeUnit.Seconds, count: REBUILD_TOKEN_TTL_SECONDS },
  })
  await input.rebuild()
  const published = await publishBloomReadyMarkersIfUnchanged({
    guardKey: input.tokenKey,
    expected: token,
    readyKeys: input.readyKeys,
    value: input.value,
    ttlSeconds: input.ttlSeconds,
    unlinkGuard: true,
  })
  if (!published) await input.enqueueCoveringRebuild()
}

/**
 * After a failed add: unlink the ready marker and the token of any running rebuild, then ask for a
 * rebuild if either existed. One `UNLINK`, which Valkey still accepts when it is out of memory and
 * refuses the writes that made the add fail. A step that fails is retried in this process, so until
 * it succeeds the filter can stay ready without the key. A retried `UNLINK` asks for a rebuild even
 * if neither key existed. Never throws.
 */
export async function invalidateBloomReadyAfterFailedAdd(input: {
  readyKey: string
  tokenKey: string
  enqueueCoveringRebuild: () => Promise<unknown>
  onError: (err: Error) => void
}): Promise<void> {
  await invalidateThenRebuildBloom({
    readyKey: input.readyKey,
    makeUnready: async () => (await bloomValkeyClient.unlink([input.readyKey, input.tokenKey])) > 0,
    enqueueCoveringRebuild: input.enqueueCoveringRebuild,
    onError: input.onError,
  })
}
