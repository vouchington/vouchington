import { expect, it, describe } from 'vitest'
import { randomUUID } from 'node:crypto'
import {
  createTestUser,
  getUrlHostnameTopicId,
  insertTestTopic,
  insertTestUrlHostname,
  restoreTopic,
  softDeleteTopic,
} from '@voucha/test-helpers'
import { linkHostnameToSourceTopic, setTopicHostnameLink } from './hostname-link.mts'
import { getTopicByAny } from './get.mts'
import { resolveEmailDomainHostnameId } from '../email-address-validator/email-domain-context.mts'
import { getUrlHostnameByAny } from '../urls-hostnames/get.mts'
import { caches } from '@services/entity-cache/caches'
import { getUrlHostnameByAnyCached } from '../entity-fetch/get.mts'
import {
  withCommittedPostgresTransactionForTest,
  withPostgresTransactionForTest,
} from '@voucha/test-helpers/postgres-transaction'
import {
  failNextHostnameCacheDeleteForTest,
  getHostnameCacheInvalidationWorkForTest,
  makeHostnameCacheInvalidationAvailableForTest,
} from '@voucha/test-helpers/hostname-cache-invalidation'
import { drainHostnameCacheInvalidationWork } from '@services/entity-cache/hostname-invalidation-drain'

describe('hostname-link', () => {
  it('promotes an existing email-only hostname when a topic links it by ID', async () => {
    const user = await createTestUser({ administrator: true })
    const suffix = randomUUID()
    const topicId = await insertTestTopic({
      name: `Email Domain Topic ${suffix}`,
      slug: `email-domain-topic-${suffix}`,
      createdById: user.id,
    })
    const hostnameId = await resolveEmailDomainHostnameId(`owner@topic-${suffix}.example.com`)
    if (!hostnameId) throw new Error('Expected email domain hostname')
    expect((await getUrlHostnameByAny(hostnameId))?.publicly_introduced_at).toBeNull()

    await setTopicHostnameLink(topicId, hostnameId)
    expect((await getUrlHostnameByAny(hostnameId))?.publicly_introduced_at).toBeInstanceOf(Date)
  })

  it('evicts a cached email-only hostname after its topic link commits', async () => {
    const user = await createTestUser({ administrator: true })
    const suffix = randomUUID()
    const topicId = await insertTestTopic({
      name: `Cached Hostname Topic ${suffix}`,
      slug: `cached-hostname-topic-${suffix}`,
      createdById: user.id,
    })
    const domain = `cached-topic-${suffix}.example.com`
    const hostnameId = await resolveEmailDomainHostnameId(`owner@${domain}`)
    if (!hostnameId) throw new Error('Expected email domain hostname')
    const privateHostname = await getUrlHostnameByAnyCached(hostnameId)
    expect(privateHostname?.publicly_introduced_at).toBeNull()
    await caches.url_hostnames.set(hostnameId, privateHostname)
    await caches.url_hostnames.set(domain, privateHostname)

    await withCommittedPostgresTransactionForTest(async query => {
      await setTopicHostnameLink(topicId, hostnameId, { query })
      expect((await getUrlHostnameByAnyCached(hostnameId))?.publicly_introduced_at).toBeNull()
    })

    for (const key of [hostnameId, domain]) {
      expect((await getUrlHostnameByAnyCached(key))?.publicly_introduced_at).toBeInstanceOf(Date)
    }
  })

  it.each(['primary', 'source'] as const)(
    'retains %s topic promotion for cache retry after eviction fails',
    async kind => {
      const user = await createTestUser({ administrator: true })
      const suffix = randomUUID()
      const topicId = await insertTestTopic({
        name: `Cache Retry ${kind} ${suffix}`,
        slug: `cache-retry-${kind}-${suffix}`,
        createdById: user.id,
        ...(kind === 'source' ? { topicType: 'rss_feed' as const } : {}),
      })
      const domain = `cache-retry-${kind}-${suffix}.example.com`
      const hostnameId = await resolveEmailDomainHostnameId(`owner@${domain}`)
      if (!hostnameId) throw new Error('Expected email domain hostname')
      const privateHostname = await getUrlHostnameByAnyCached(hostnameId)
      expect(privateHostname?.publicly_introduced_at).toBeNull()
      await caches.url_hostnames.set(hostnameId, privateHostname)

      const restoreFailure = failNextHostnameCacheDeleteForTest(hostnameId)
      try {
        if (kind === 'source') await linkHostnameToSourceTopic(topicId, hostnameId)
        else await setTopicHostnameLink(topicId, hostnameId)
      } finally {
        restoreFailure()
      }
      expect((await getUrlHostnameByAny(hostnameId))?.publicly_introduced_at).toBeInstanceOf(Date)
      expect(await getHostnameCacheInvalidationWorkForTest(hostnameId)).toMatchObject({
        lease_token: null,
        attempt_count: 1,
      })
      await makeHostnameCacheInvalidationAvailableForTest(hostnameId)
      expect(await drainHostnameCacheInvalidationWork({ hostnameIds: [hostnameId] })).toBe(1)
      expect((await getUrlHostnameByAnyCached(hostnameId))?.publicly_introduced_at).toBeInstanceOf(
        Date,
      )
    },
  )

  it('setTopicHostnameLink links topic and hostname in both directions', async () => {
    const user = await createTestUser({ administrator: true })
    const random = Math.random().toString(36).slice(2, 8)
    const topicId = await insertTestTopic({
      name: `Hostname Topic ${random}`,
      slug: `hostname-topic-${random}`,
      createdById: user!.id,
    })
    const hostnameId = await insertTestUrlHostname({
      hostname: `topic-link-${random}.example.com`,
    })
    await setTopicHostnameLink(topicId, hostnameId)

    const topic = await getTopicByAny(topicId)
    const hostnameTopicId = await getUrlHostnameTopicId(hostnameId)

    expect(topic?.hostname_id).toBe(hostnameId)
    expect(hostnameTopicId).toBe(topicId)
  })

  it('setTopicHostnameLink rejects linking a hostname that belongs to another topic', async () => {
    const user = await createTestUser({ administrator: true })
    const random = Math.random().toString(36).slice(2, 8)
    const firstTopicId = await insertTestTopic({
      name: `First Hostname Topic ${random}`,
      slug: `first-hostname-topic-${random}`,
      createdById: user!.id,
    })
    const secondTopicId = await insertTestTopic({
      name: `Second Hostname Topic ${random}`,
      slug: `second-hostname-topic-${random}`,
      createdById: user!.id,
    })
    const hostnameId = await insertTestUrlHostname({
      hostname: `topic-conflict-${random}.example.com`,
    })
    await setTopicHostnameLink(firstTopicId, hostnameId)

    await expect(setTopicHostnameLink(secondTopicId, hostnameId)).rejects.toThrow(
      'Hostname is already linked to another topic',
    )
  })

  it('linkHostnameToSourceTopic sets topics.hostname_id but does not claim url_hostnames.topic_id', async () => {
    const user = await createTestUser({ administrator: true })
    const random = Math.random().toString(36).slice(2, 8)
    const topicId = await insertTestTopic({
      name: `Source Topic ${random}`,
      slug: `source-topic-${random}`,
      createdById: user!.id,
      topicType: 'rss_feed',
    })
    const hostnameId = await insertTestUrlHostname({
      hostname: `source-link-${random}.example.com`,
    })
    await linkHostnameToSourceTopic(topicId, hostnameId)

    const topic = await getTopicByAny(topicId)
    const hostnameTopicId = await getUrlHostnameTopicId(hostnameId)

    expect(topic?.hostname_id).toBe(hostnameId)
    expect(hostnameTopicId).toBeNull()
  })

  it('rejects a hostname move when a deleted source revives after the cleanup lookup', async () => {
    const user = await createTestUser({ administrator: true })
    const suffix = randomUUID()
    const topicId = await insertTestTopic({
      name: `Deleted Source ${suffix}`,
      slug: `deleted-source-${suffix}`,
      createdById: user.id,
      topicType: 'rss_feed',
    })
    const oldId = await insertTestUrlHostname({ hostname: `old-${suffix}.example.com` })
    const newId = await insertTestUrlHostname({ hostname: `new-${suffix}.example.com` })
    await setTopicHostnameLink(topicId, oldId)
    await softDeleteTopic(topicId, user.id)

    await expect(
      withPostgresTransactionForTest(
        query => linkHostnameToSourceTopic(topicId, newId, { query }),
        { marker: '/* clearOtherHostnameLinks */', complete: () => restoreTopic(topicId) },
      ),
    ).rejects.toMatchObject({ status: 409 })
    expect((await getTopicByAny(topicId))?.hostname_id).toBe(oldId)
    expect(await getUrlHostnameTopicId(oldId)).toBe(topicId)
  })

  it('linkHostnameToSourceTopic clears a legacy claim from the previous hostname', async () => {
    const user = await createTestUser({ administrator: true })
    const random = Math.random().toString(36).slice(2, 8)
    const topicId = await insertTestTopic({
      name: `Source Topic Move ${random}`,
      slug: `source-topic-move-${random}`,
      createdById: user!.id,
      topicType: 'rss_feed',
    })
    const oldHostnameId = await insertTestUrlHostname({
      hostname: `source-old-${random}.example.com`,
    })
    const newHostnameId = await insertTestUrlHostname({
      hostname: `source-new-${random}.example.com`,
    })
    await setTopicHostnameLink(topicId, oldHostnameId)

    await linkHostnameToSourceTopic(topicId, newHostnameId)

    const topic = await getTopicByAny(topicId)
    expect(topic?.hostname_id).toBe(newHostnameId)
    expect(await getUrlHostnameTopicId(oldHostnameId)).toBeNull()
    expect(await getUrlHostnameTopicId(newHostnameId)).toBeNull()
  })

  it('linkHostnameToSourceTopic preserves another topic claim on the previous hostname', async () => {
    const user = await createTestUser({ administrator: true })
    const random = Math.random().toString(36).slice(2, 8)
    const domainTopicId = await insertTestTopic({
      name: `Domain Topic ${random}`,
      slug: `domain-topic-${random}`,
      createdById: user!.id,
    })
    const sourceTopicId = await insertTestTopic({
      name: `Source Topic Domain Move ${random}`,
      slug: `source-topic-domain-move-${random}`,
      createdById: user!.id,
      topicType: 'rss_feed',
    })
    const oldHostnameId = await insertTestUrlHostname({
      hostname: `source-domain-old-${random}.example.com`,
    })
    const newHostnameId = await insertTestUrlHostname({
      hostname: `source-domain-new-${random}.example.com`,
    })
    await setTopicHostnameLink(domainTopicId, oldHostnameId)
    await linkHostnameToSourceTopic(sourceTopicId, oldHostnameId)

    await linkHostnameToSourceTopic(sourceTopicId, newHostnameId)

    const topic = await getTopicByAny(sourceTopicId)
    expect(topic?.hostname_id).toBe(newHostnameId)
    expect(await getUrlHostnameTopicId(oldHostnameId)).toBe(domainTopicId)
    expect(await getUrlHostnameTopicId(newHostnameId)).toBeNull()
  })
})
