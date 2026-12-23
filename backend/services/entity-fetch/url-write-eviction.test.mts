import { describe, expect, it } from 'vitest'
import { createTestTopic, createTestUser } from '@voucha/test-helpers'
import { mergeTopicIdsForTest } from '@voucha/test-helpers/merge-topics'
import { withCommittedPostgresTransactionForTest } from '@voucha/test-helpers/postgres-transaction'
import { captureScopedTestQueries } from '@voucha/test-helpers/query-capture'
import { fillValkeyCache } from '@voucha/test-helpers/valkey-cache-fill'
import { caches } from '@services/entity-cache/caches'
import { addAdditionalHostname } from '@services/topics/additional-hostnames'
import { linkHostnameToSourceTopic, setTopicHostnameLink } from '@services/topics/hostname-link'
import { addUrl } from '@services/urls'
import { writeCanonicalUrl } from '@services/urls/set-canonical-batch'
import { setCanonicalUrl } from '@services/urls/set-canonical'
import { recordHostnameConfigurationFailure } from '@services/urls-hostnames/dns-failures'
import { getUrlByAnyCached, getUrlHostnameByAnyCached, getUrlsByIdCachedBatch } from './get.mts'

type EntryCache = typeof caches.urls

/** Creating or changing a row blocks refills for a while. Drop entry and block, then warm. */
async function warm(cache: EntryCache, key: string, read: () => Promise<unknown>) {
  const { physicalKeys, serializedKeys } = cache.getPhysicalCacheKeys([key])
  const block = `cache:${cache.prefix}:invalidation:{${serializedKeys[0]}}`
  await cache.getClient().del([...physicalKeys, block])
  await fillValkeyCache(cache, key, read)
  expect(await captureScopedTestQueries(read)).toEqual([])
}

async function addTestUrl() {
  const url = await addUrl(null, `https://evict-${crypto.randomUUID()}.example.com/Page`, {
    skipCreatedEvents: true,
  })
  if (!url) throw new Error('Failed to create URL fixture')
  return url
}

async function warmUrl(id: string) {
  const read = () => getUrlByAnyCached(id)
  const url = await read()
  if (!url) throw new Error('Expected a stored URL')
  await warm(caches.url_hostnames, url.hostname.id, () =>
    getUrlHostnameByAnyCached(url.hostname.id),
  )
  await warm(caches.urls, id, read)
}

const canonicalOf = async (reference: string) =>
  (await getUrlByAnyCached(reference))?.canonical_url_id

describe('cached URLs and hostnames after writes', () => {
  it('evicts a rewritten source and its repointed aliases', async () => {
    const [alias, source, target] = await Promise.all([addTestUrl(), addTestUrl(), addTestUrl()])
    await setCanonicalUrl(alias.id, source.id)
    await warmUrl(alias.id)
    await warmUrl(source.id)

    await setCanonicalUrl(source.id, target.id)

    expect(await canonicalOf(source.id)).toBe(target.id)
    expect(await canonicalOf(alias.id)).toBe(target.id)
    const batch = await getUrlsByIdCachedBatch([source.id, alias.id])
    expect(batch.map(url => url?.canonical_url_id)).toEqual([target.id, target.id])
  })

  it('evicts a variant target that an authoritative redirect promotes to root', async () => {
    const [variant, root] = await Promise.all([addTestUrl(), addTestUrl()])
    await setCanonicalUrl(variant.id, root.id)
    await warmUrl(variant.id)

    await setCanonicalUrl(root.id, variant.id, { promoteVariantTarget: true })

    expect(await canonicalOf(variant.id)).toBeNull()
  })

  it('keeps the entry until the canonical write commits', async () => {
    const [source, target] = await Promise.all([addTestUrl(), addTestUrl()])
    await warmUrl(source.id)

    await withCommittedPostgresTransactionForTest(async query => {
      await writeCanonicalUrl({ urlId: source.id, canonicalUrlId: target.id }, query)
      expect(await captureScopedTestQueries(() => getUrlByAnyCached(source.id))).toEqual([])
    })

    expect(await canonicalOf(source.id)).toBe(target.id)
  })

  it('serves a URL asked for by text or uppercase id from the entry the write evicts', async () => {
    const [source, target] = await Promise.all([addTestUrl(), addTestUrl()])
    const references = [source.id.toUpperCase(), source.url, `${source.url}#section`]
    // Read every spelling first, so any entry kept under a spelling would be warm.
    await warmUrl(source.id)
    for (const reference of references) await canonicalOf(reference)

    await setCanonicalUrl(source.id, target.id)

    for (const reference of references) expect(await canonicalOf(reference)).toBe(target.id)
  })

  it('evicts a hostname that repeated configuration failures make uncrawlable', async () => {
    const url = await addTestUrl()
    const { id, hostname } = url.hostname
    await warmUrl(url.id)
    await warm(caches.url_hostnames, hostname, () => getUrlHostnameByAnyCached(hostname))

    await recordHostnameConfigurationFailure(id)
    await recordHostnameConfigurationFailure(id)
    // The counters are not cached, so nothing is evicted below the limit.
    expect(await captureScopedTestQueries(() => getUrlByAnyCached(url.id))).toEqual([])
    await recordHostnameConfigurationFailure(id)

    expect((await getUrlHostnameByAnyCached(id))?.is_crawlable).toBe(false)
    expect((await getUrlHostnameByAnyCached(hostname))?.is_crawlable).toBe(false)
    expect((await getUrlByAnyCached(url.id))?.hostname.is_crawlable).toBe(false)
  })

  it('evicts hostnames whose topic a primary hostname link sets or clears', async () => {
    const user = await createTestUser()
    const [topic, first, second] = await Promise.all([
      createTestTopic({ user }),
      addTestUrl(),
      addTestUrl(),
    ])
    const topicOf = async (id: string) => (await getUrlHostnameByAnyCached(id))?.topic_id
    await warmUrl(first.id)

    await setTopicHostnameLink(topic.id, first.hostname.id)
    expect(await topicOf(first.hostname.id)).toBe(topic.id)
    // The URL entry embeds a hostname snapshot; the hostname cache answers for every field.
    expect((await getUrlByAnyCached(first.id))?.hostname.topic_id).toBe(topic.id)

    await warmUrl(first.id)
    await setTopicHostnameLink(topic.id, second.hostname.id)
    expect(await topicOf(first.hostname.id)).toBeNull()

    await warmUrl(second.id)
    await linkHostnameToSourceTopic(topic.id, first.hostname.id)
    expect(await topicOf(second.hostname.id)).toBeNull()
  })

  it('evicts a hostname that a topic merge moves to the destination', async () => {
    const [admin, url] = await Promise.all([createTestUser({ administrator: true }), addTestUrl()])
    const [source, destination] = await Promise.all([
      createTestTopic({ user: admin }),
      createTestTopic({ user: admin }),
    ])
    const { id, hostname } = url.hostname
    await addAdditionalHostname(source.id, hostname, admin.id)
    await warmUrl(url.id)
    await warm(caches.url_hostnames, hostname, () => getUrlHostnameByAnyCached(hostname))

    await mergeTopicIdsForTest(admin, source.id, destination.id)

    expect((await getUrlHostnameByAnyCached(id))?.topic_id).toBe(destination.id)
    expect((await getUrlHostnameByAnyCached(hostname))?.topic_id).toBe(destination.id)
  })
})
