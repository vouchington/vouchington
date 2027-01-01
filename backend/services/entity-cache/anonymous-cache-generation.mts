import { randomUUID } from 'node:crypto'
import { primaryCacheValkeyClient } from '@data-stores/valkey/clients'
import { getRequestContextIdentity } from '@modules/utils/request-context'

const GENERATION_KEY = 'anonymous-cache:legal-generation'
const requestGenerations = new WeakMap<object, Promise<string>>()

/** A shared namespace fence for anonymous origin caches after legal revocation. */
export function getAnonymousCacheGeneration(): Promise<string> {
  const request = getRequestContextIdentity()
  if (!request) return readAnonymousCacheGeneration()

  const cached = requestGenerations.get(request)
  if (cached) return cached

  const pending = readAnonymousCacheGeneration().catch((err: unknown) => {
    if (requestGenerations.get(request) === pending) requestGenerations.delete(request)
    throw err
  })
  requestGenerations.set(request, pending)
  return pending
}

async function readAnonymousCacheGeneration(): Promise<string> {
  const existing = await primaryCacheValkeyClient.get(GENERATION_KEY)
  if (existing) return String(existing)
  await primaryCacheValkeyClient.set(GENERATION_KEY, randomUUID(), {
    conditionalSet: 'onlyIfDoesNotExist',
  })
  const initialized = await primaryCacheValkeyClient.get(GENERATION_KEY)
  if (!initialized) throw new Error('Anonymous cache generation could not be initialized')
  return String(initialized)
}

/** Old in-flight fills remain in the prior namespace; legal delivery retries may call this again. */
export async function advanceAnonymousCacheGeneration(): Promise<void> {
  await primaryCacheValkeyClient.set(GENERATION_KEY, randomUUID())
  const request = getRequestContextIdentity()
  if (request) requestGenerations.delete(request)
}
