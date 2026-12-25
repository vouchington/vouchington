import { it, expect, describe } from 'vitest'
import { randomUUID } from 'node:crypto'
import {
  getUserPrivateByAnyCached,
  getUserPublicByAnyCached,
  getUserPublicByAnyCachedBatch,
  getTopicByAnyCached,
  getTopicByAnyWithRedirectCached,
} from './get.mts'
import { caches } from '@services/entity-cache/caches'
import {
  createTestUser,
  safeUsername,
  enableQueryCapture,
  stopTestQueryCapture,
  WEB_PROVENANCE,
} from '@voucha/test-helpers'
import { updateUserFields } from '@services/users/update-fields'
import { getPublicUsersByAnyBatch } from '@services/users/get-public-batch'
import { getUserMetricsByAnyCached } from './metrics.mts'
import { createTopic } from '@services/topics/create'
import { mergeTopicsForTest as mergeTopicAliases } from '@voucha/test-helpers/merge-topics'
import { getPrivateUserByAny, getPublicUserByAny } from '@services/users/get'
import { getTopicByAny, getTopicByAnyWithRedirect } from '@services/topics/get'
import type { PrivateUser, PublicUser } from '@services/users/types'
import type { Topic } from '@services/topics/types'
import { deleteUserForTest } from '@voucha/test-helpers/services/users/delete-test-support'
import { settleCacheFills } from '@voucha/test-helpers/settle-cache-fills'

describe('get', () => {
  it('getUserPrivateByAnyCached returns cached user by username', async () => {
    const user = await createTestUser({ administrator: true })
    const result1 = (await getUserPrivateByAnyCached(user!.username!)) as PrivateUser | null
    expect(result1!.id).toBe(user!.id)

    const result2 = (await getUserPrivateByAnyCached(user!.username!)) as PrivateUser | null
    expect(result2!.id).toBe(user!.id)
  })

  it('getUserPrivateByAnyCached handles case-insensitive keys', async () => {
    const user = await createTestUser({ administrator: true })
    const result1 = (await getUserPrivateByAnyCached(user!.id.toUpperCase())) as PrivateUser | null
    expect(result1!.id).toBe(user!.id)

    const result2 = (await getUserPrivateByAnyCached(
      user!.username!.toUpperCase(),
    )) as PrivateUser | null
    expect(result2!.id).toBe(user!.id)
  })

  it('getUserPrivateByAnyCached returns null for non-existent user', async () => {
    const fakeId = 'ffffffff-ffff-ffff-ffff-ffffffffffff'
    const result = await getUserPrivateByAnyCached(fakeId)
    expect(result).toBeNull()
  })

  it('getUserPublicByAnyCached returns cached user by username', async () => {
    const user = await createTestUser({ administrator: true })
    const result1 = (await getUserPublicByAnyCached(user!.username!)) as PublicUser | null
    expect(result1!.id).toBe(user!.id)

    const result2 = (await getUserPublicByAnyCached(user!.username!)) as PublicUser | null
    expect(result2!.id).toBe(user!.id)
  })

  it('getUserPublicByAnyCached handles case-insensitive keys', async () => {
    const user = await createTestUser({ administrator: true })
    const result1 = (await getUserPublicByAnyCached(user!.id.toUpperCase())) as PublicUser | null
    expect(result1!.id).toBe(user!.id)

    const result2 = (await getUserPublicByAnyCached(
      user!.username!.toUpperCase(),
    )) as PublicUser | null
    expect(result2!.id).toBe(user!.id)
  })

  it('getUserPublicByAnyCached returns null for non-existent user', async () => {
    const result = await getUserPublicByAnyCached(randomUUID())
    expect(result).toBeNull()
  })

  it('stops resolving a deleted user through every cached user getter right after deletion', async () => {
    const user = await createTestUser()
    const username = user.username!
    await getUserPrivateByAnyCached(user.id)
    await getUserPrivateByAnyCached(username)
    await getUserPublicByAnyCached(user.id)
    await getUserPublicByAnyCached(username)
    await getUserPublicByAnyCachedBatch([user.id, username])
    await getUserMetricsByAnyCached(user.id)
    await getUserMetricsByAnyCached(username)

    await deleteUserForTest(user, user)

    expect(await getUserPrivateByAnyCached(user.id)).toBeNull()
    expect(await getUserPrivateByAnyCached(username)).toBeNull()
    expect(await getUserPublicByAnyCached(user.id)).toBeNull()
    expect(await getUserPublicByAnyCached(username)).toBeNull()
    expect(await getUserPublicByAnyCachedBatch([user.id, username])).toEqual([null, null])
    await expect(getUserMetricsByAnyCached(user.id)).rejects.toMatchObject({ status: 404 })
    expect(await getUserMetricsByAnyCached(username)).toBeNull()
  })

  it('refreshes the public batch by ID after a username change', async () => {
    const user = await createTestUser()
    const ids = [user.id]
    const before = await getPublicUsersByAnyBatch(ids)
    await getUserPublicByAnyCachedBatch(ids)
    expect(await getUserPublicByAnyCachedBatch(ids)).toMatchObject([
      { id: user.id, username: before[0]?.username },
    ])
    const username = safeUsername('renamed')
    await updateUserFields(user.id, { username }, user)
    expect(await getUserPublicByAnyCachedBatch(ids)).toMatchObject([{ id: user.id, username }])
    expect(await getUserPublicByAnyCachedBatch([user.username!])).toEqual([null])
  })

  it('serves a cached user hit without running a query', async () => {
    const user = await createTestUser()
    await settleCacheFills(async () => {
      await getUserPrivateByAnyCached(user.id)
      await getUserPublicByAnyCached(user.id)
      await getUserPublicByAnyCachedBatch([user.id])
    })

    enableQueryCapture()
    let queries: ReturnType<typeof stopTestQueryCapture>
    try {
      await getUserPrivateByAnyCached(user.id)
      await getUserPublicByAnyCached(user.id)
      await getUserPublicByAnyCachedBatch([user.id])
    } finally {
      queries = stopTestQueryCapture()
    }

    expect(queries).toEqual([])
  })

  it('getTopicByAnyCached returns cached topic by slug', async () => {
    const user = await createTestUser({ administrator: true })
    const random = Math.random().toString(36).slice(2, 15)
    const topic = await createTopic(user!, WEB_PROVENANCE, {
      name: `Test Topic ${random}`,
      slug: `test-topic-${random}`,
    })
    const result1 = (await getTopicByAnyCached(topic.slug)) as Topic | null
    expect(result1!.id).toBe(topic.id)

    const result2 = (await getTopicByAnyCached(topic.slug)) as Topic | null
    expect(result2!.id).toBe(topic.id)
  })

  it('getTopicByAnyCached handles case-insensitive ID and slug keys', async () => {
    const user = await createTestUser({ administrator: true })
    const random = Math.random().toString(36).slice(2, 15)
    const topic = await createTopic(user!, WEB_PROVENANCE, {
      name: `Test Topic ${random}`,
      slug: `test-topic-${random}`,
    })
    // ID keys are case-insensitive
    const result1 = (await getTopicByAnyCached(topic.id.toUpperCase())) as Topic | null
    expect(result1!.id).toBe(topic.id)

    const result2 = (await getTopicByAnyCached(topic.slug.toUpperCase())) as Topic | null
    expect(result2!.id).toBe(topic.id)
  })

  it('getTopicByAnyCached returns null for non-existent topic', async () => {
    const fakeId = '00000000-0000-0000-0000-000000000000'
    const result = await getTopicByAnyCached(fakeId)
    // getTopicByAny returns null, but cacheGetByAny may return undefined
    expect(result).toBeFalsy()
  })

  it('caches.users_private has correct prefix and TTL', () => {
    expect(caches.users_private.prefix).toBe('users_private')
    expect(caches.users_private.ttl).toBeGreaterThan(0)
  })

  it('caches.users_public has correct prefix and TTL', () => {
    expect(caches.users_public.prefix).toBe('users_public:v2')
    expect(caches.users_public.ttl).toBeGreaterThan(0)
  })

  it('caches.topics has correct prefix and TTL', () => {
    expect(caches.topics.prefix).toBe('topics:v3')
    expect(caches.topics.ttl).toBeGreaterThan(0)
  })

  it('caches.topics_with_redirect has correct prefix and TTL', () => {
    expect(caches.topics_with_redirect.prefix).toBe('topics_with_redirect:v3')
    expect(caches.topics_with_redirect.ttl).toBeGreaterThan(0)
  })

  it('getUserPrivateByAnyCached matches getPrivateUserByAny result', async () => {
    const user = await createTestUser({ administrator: true })
    const cached = (await getUserPrivateByAnyCached(user!.id)) as PrivateUser | null
    const direct = await getPrivateUserByAny(user!.id)
    const cachedAgain = (await getUserPrivateByAnyCached(user!.id)) as PrivateUser | null

    expect(direct).toBeDefined()
    expect(cached!.id).toBe(user!.id)
    expect(cached!.id).toBe(direct!.id)
    expect(cached!.username).toBe(direct!.username)
    expect(cachedAgain!.id).toBe(user!.id)
  })

  it('getUserPublicByAnyCached matches getPublicUserByAny result', async () => {
    const user = await createTestUser({ administrator: true })
    const cached = (await getUserPublicByAnyCached(user!.id)) as PublicUser | null
    const direct = await getPublicUserByAny(user!.id)
    const cachedAgain = (await getUserPublicByAnyCached(user!.id)) as PublicUser | null

    expect(direct).toBeDefined()
    expect(cached!.id).toBe(user!.id)
    expect(cached!.id).toBe(direct!.id)
    expect(cached!.username).toBe(direct!.username)
    expect(cachedAgain!.id).toBe(user!.id)
  })

  it('getTopicByAnyCached matches getTopicByAny result', async () => {
    const user = await createTestUser({ administrator: true })
    const random = Math.random().toString(36).slice(2, 15)
    const topic = await createTopic(user!, WEB_PROVENANCE, {
      name: `Test Topic ${random}`,
      slug: `test-topic-${random}`,
    })
    const cached = (await getTopicByAnyCached(topic.id)) as Topic | null
    const direct = await getTopicByAny(topic.id)
    const cachedAgain = (await getTopicByAnyCached(topic.id)) as Topic | null

    expect(direct).toBeDefined()
    expect(cached!.id).toBe(topic.id)
    expect(cached!.id).toBe(direct!.id)
    expect(cached!.slug).toBe(direct!.slug)
    expect(cachedAgain!.id).toBe(topic.id)
  })

  it('getTopicByAnyWithRedirectCached matches redirect-aware topic lookups', async () => {
    const user = await createTestUser({ administrator: true })
    const random = Math.random().toString(36).slice(2, 15)
    const source = await createTopic(user!, WEB_PROVENANCE, {
      name: `Source Topic ${random}`,
      slug: `source-topic-${random}`,
    })
    const destination = await createTopic(user!, WEB_PROVENANCE, {
      name: `Destination Topic ${random}`,
      slug: `destination-topic-${random}`,
    })

    await mergeTopicAliases(user!, source, destination)

    const cached = await getTopicByAnyWithRedirectCached(source.slug)
    const direct = await getTopicByAnyWithRedirect(source.slug)

    expect(direct).toBeDefined()
    expect(cached!.topic.id).toBe(direct!.topic.id)
    expect(cached!.topic_redirect).toEqual(direct!.topic_redirect)
  })
})
