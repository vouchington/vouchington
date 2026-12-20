import { caches } from '../../services/entity-cache/caches.mts'
import { expect } from 'vitest'

const cache = caches.users_private

export async function allowStatementActorCacheFill(actorId: string) {
  // Fixture writes block refills for 60 seconds. Clear only this actor's ID marker
  // after setup so the warm-up still has to populate the real cache.
  await cache.getClient().del([`cache:${cache.prefix}:invalidation:{${actorId}}`])
}

export async function expectWarmStatementActor(actorId: string) {
  expect(await cache.get(actorId)).toMatchObject({
    id: actorId,
  })
}
