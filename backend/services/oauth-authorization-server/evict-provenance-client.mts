import { setTimeout as delay } from 'node:timers/promises'
import onError from '@modules/on-error'
import { caches } from '@services/entity-cache/caches'

// The write has committed. Retry transient failures without making the caller repeat the write.
export async function evictProvenanceClient(id: string): Promise<void> {
  try {
    await caches.provenance_clients.delete(id)
  } catch (err) {
    onError(err instanceof Error ? err : new Error(String(err)))
    await delay(250)
    await caches.provenance_clients.delete(id).catch(onError)
  }
}
