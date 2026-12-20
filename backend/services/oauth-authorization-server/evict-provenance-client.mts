import onError from '@modules/on-error'
import { caches } from '@services/entity-cache/caches'
import { CACHE_TTLS_SECONDS } from '@services/entity-cache/config'

// The write has committed. Keep repairing in the background until the stale value expires.
export async function evictProvenanceClient(id: string): Promise<void> {
  const expiresAt = Date.now() + CACHE_TTLS_SECONDS.provenance_clients * 1000
  async function attempt(waitMs: number): Promise<void> {
    try {
      await caches.provenance_clients.delete(id)
    } catch (err) {
      onError(err instanceof Error ? err : new Error(String(err)))
      if (Date.now() + waitMs < expiresAt) {
        setTimeout(() => {
          void attempt(Math.min(waitMs * 2, 60_000)).catch(onError)
        }, waitMs).unref()
      }
    }
  }
  await attempt(100)
}
