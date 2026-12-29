import { sessionValkeyClient } from '../../data-stores/valkey/clients.mts'
import {
  getValidSessionKey,
  invalidateSessionValidity,
} from '../../data-stores/valkey/session-validity.mts'
import { topicCacheGroups } from '../../services/entity-cache/topic-feed-keys.mts'
import { testCacheReads } from '../../data-stores/valkey/cache.mts'
import { caches } from '../../services/entity-cache/caches.mts'
import { createTestUser as createUser } from '@voucha/test-helpers'
import { settleCacheFills } from '../settle-cache-fills.mts'
import { measureRequest } from './request-query-profile.mts'
import { expect, type TestContext } from 'vitest'
import type { createRequest } from './server.mts'

export function assertSerialBudget({ task }: TestContext) {
  if (task.concurrent)
    throw new Error(
      'Statement budgets require serial tests because the cache bypass is process-wide',
    )
}

const keys = new Set<string>()
export async function createTestUser(...args: Parameters<typeof createUser>) {
  const user = await createUser(...args)
  keys.add(user.id)
  if (user.username) keys.add(user.username.toLowerCase())
  return user
}
/** Lifts the 60-second refill block that a user write leaves on that user's caches. */
export async function clearInvalidationMarkers(userKeys: Iterable<string>) {
  const ids = [...userKeys]
  if (!ids.length) return
  const markers = [
    caches.users_public,
    caches.users_private,
    caches.user_metrics,
    caches.user_metrics_owner,
    caches.markdown_admin,
    caches.public_bluesky_accounts,
  ].flatMap(cache => ids.map(key => `cache:${cache.prefix}:invalidation:{${key}}`))
  await caches.users_private.getClient().del(markers)
}
/** Lifts the refill block that a write leaves on an entry. */
export async function clearEntryMarkers(cache: { prefix: string }, entryKeys: string[]) {
  const markers = entryKeys.map(key => `cache:${cache.prefix}:invalidation:{${key}}`)
  await caches.users_private.getClient().del(markers)
}

// Let the warm budget request refill entries evicted by the alias write or hostname link.
export async function clearTopicMarkers(topicId: string) {
  const groups = await topicCacheGroups([topicId])
  await Promise.all([
    ...groups.map(group => clearEntryMarkers(group.cache, group.keys)),
    clearEntryMarkers(caches.topic_metrics, [topicId]),
    clearEntryMarkers(caches.topic_elections, [topicId]),
  ])
}

/**
 * A budget file's own fixtures write rows behind these entries (its cache is private to it), and each
 * eviction would otherwise refuse the measured refill.
 */
async function clearSharedEntryMarkers() {
  await Promise.all([
    clearEntryMarkers(caches.curated_aside_items, ['topic', 'source', 'community']),
    clearEntryMarkers(caches.copyright_jurisdiction_availability, ['all']),
    clearEntryMarkers(caches.referral_link_validation_list, ['all']),
  ])
}
// Drain the fixture keys together, including users created by individual cases.
async function clearFixtureMarkers() {
  await clearInvalidationMarkers(keys)
  keys.clear()
}
export async function prepareStatementActor(agent: ReturnType<typeof createRequest>) {
  await clearFixtureMarkers()
  await settleCacheFills(() => agent.get('/api/v1/auth/me').expect(200))
}

function assertStatementBudget(result: Awaited<ReturnType<typeof measureRequest>>, budget: number) {
  const { route, statements, annotations } = result
  if (statements === budget && annotations.length === statements) return
  const action = statements < budget ? 'Regenerate the budget. ' : ''
  throw new Error(
    `${route} expected ${budget} statements, counted ${statements}. ${action}Annotations (${annotations.length}): ${annotations.join(', ') || '(none)'}`,
  )
}

export async function checkBudget(
  actor: { id: string; agent: ReturnType<typeof createRequest> } | undefined,
  route: string,
  budget: { cold: number; warm: number; coldPrimary?: number; warmPrimary?: number },
  send: (id: string) => Promise<unknown>,
) {
  await Promise.all([clearFixtureMarkers(), clearSharedEntryMarkers()])
  if (!testCacheReads) throw new Error('Test only')
  const actorId = actor?.id
  // A cached session keeps getPrivateUserByAny in the cold inventory. After 30s the
  // profiler instead sees a leading isDurablyRevoked and charges both to authentication.
  // Re-prime through the real endpoint before a session can expire mid-test (5s timeout).
  if (actor) {
    const { agent } = actor
    const key = getValidSessionKey(agent.sid)
    if ((await sessionValkeyClient.ttl(key)) <= 5) {
      await invalidateSessionValidity([agent.sid])
      await prepareStatementActor(agent)
      expect(await sessionValkeyClient.ttl(key)).toBeGreaterThan(5)
    }
  }
  let cold
  testCacheReads.setBypass(true)
  try {
    cold = await settleCacheFills(() => measureRequest(send, !actorId))
  } finally {
    testCacheReads.setBypass(false)
  }

  expect(cold.route).toBe(route)
  if (!actorId) expect(cold.authentication).toBe(0)
  assertStatementBudget(cold, budget.cold)
  if (actorId && !(await caches.users_private.get(actorId)))
    throw new Error(`${route} measured cold: actor missing from private cache`)
  const warm = await measureRequest(send, !actorId)
  expect(warm.route).toBe(route)
  if (!actorId) expect(warm.authentication).toBe(0)
  if (warm.statements > budget.warm && cold.statements > budget.warm)
    throw new Error(
      `${route} measured cold: expected ${budget.warm} warm statements, counted ${warm.statements} (${warm.annotations.join(', ')})`,
    )
  assertStatementBudget(warm, budget.warm)
  if (!actorId) {
    expect({ coldPrimary: cold.primary, warmPrimary: warm.primary }).toEqual({
      coldPrimary: budget.coldPrimary ?? 0,
      warmPrimary: budget.warmPrimary ?? 0,
    })
  }
  expect(warm.statements).toBeLessThanOrEqual(cold.statements)
}

export type StatementProfiles = { ownerId: string; followedId: string }

export function expectStatementProfiles(
  template: string,
  body: unknown,
  profiles: StatementProfiles,
) {
  if (template === '/api/v1/users/:idOrSlug/users/:listType')
    expect(body).toHaveProperty(
      'results',
      expect.arrayContaining([expect.objectContaining({ id: profiles.followedId })]),
    )
  if (template === '/api/v1/communities/:idOrSlug/moderation-analytics')
    expect(body).toHaveProperty(
      ['moderator_workload', 'users', profiles.ownerId, 'id'],
      profiles.ownerId,
    )
  if (
    [
      '/api/v1/communities/:idOrSlug/members',
      '/api/v1/communities/:idOrSlug/moderator-stats',
      '/api/v1/communities/:idOrSlug/modlog',
    ].includes(template)
  )
    expect(body).toHaveProperty(['users', profiles.ownerId, 'id'], profiles.ownerId)
}
