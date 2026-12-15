import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { urlsDomainsBlacklistWorkConfig } from '@services/urls-domains-blacklist/work-limits'
import { describe, expect, it } from 'vitest'
import {
  createTestBlacklistSource,
  deleteTestBlacklistSource,
  getTestBlacklistMembershipDiffAppliedAt,
  insertTestDomainBlacklist,
  listBlacklistDomainsBySource,
} from '@voucha/test-helpers'
import { waitForBlockedTestWriters } from '@voucha/test-helpers/postgres-lock-wait'
import {
  afterPostgresTransactionQueryForTest,
  beforePostgresTransactionQueryForTest,
} from '@voucha/test-helpers/injected-postgres-transactions'
import { getSourceCacheHeaders } from '@services/urls-domains-blacklist/sources'
import { syncDomainsWithDatabase } from './sync-db.mts'

describe('blocklist membership apply', () => {
  it('commits overlapping removals when shared hostnames fall on different pages', async () => {
    const suffix = sourceNameSuffix()
    const large = `large-${suffix}`
    const small = `small-${suffix}`
    const a = `a-${suffix}.example`
    const b = `b-${suffix}.example`
    const c = `c-${suffix}.example`
    const largeId = await createTestBlacklistSource({
      type: 'url',
      name: large,
      url: 'https://example.com/large.txt',
    })
    const smallId = await createTestBlacklistSource({
      type: 'url',
      name: small,
      url: 'https://example.com/small.txt',
    })
    const restore = overrideDynamicConfigFieldsForTest(urlsDomainsBlacklistWorkConfig, {
      removal_batch_size: 2,
    })
    try {
      // UUIDv7 creation order a,c,b makes a domain-ordered first page hold b
      // while the smaller feed's single statement locks c before waiting on b.
      await insertTestDomainBlacklist(a, large)
      await insertTestDomainBlacklist(c, large)
      await insertTestDomainBlacklist(b, large)
      await insertTestDomainBlacklist(b, small)
      await insertTestDomainBlacklist(c, small)
      await insertTestDomainBlacklist(`${large}.example`, large)
      await insertTestDomainBlacklist(`${small}.example`, small)
      const marker = 'syncDomainsWithDatabase:removeMemberships'
      const firstPage = Promise.withResolvers<void>()
      const stop = afterPostgresTransactionQueryForTest(
        marker,
        () => true,
        async holder => {
          stop()
          firstPage.resolve()
          await waitForBlockedTestWriters(holder, marker, 1)
        },
      )
      try {
        const larger = syncDomainsWithDatabase(largeId, new Response(`${large}.example`), 'url')
        await expect(Promise.race([firstPage.promise, larger])).resolves.toBeUndefined()
        const smaller = syncDomainsWithDatabase(smallId, new Response(`${small}.example`), 'url')
        const results = await Promise.allSettled([larger, smaller])
        expect(results).toMatchObject([
          { status: 'fulfilled', value: { domainsRemoved: 3 } },
          { status: 'fulfilled', value: { domainsRemoved: 2 } },
        ])
        await expect(listBlacklistDomainsBySource(largeId)).resolves.toEqual([`${large}.example`])
        await expect(listBlacklistDomainsBySource(smallId)).resolves.toEqual([`${small}.example`])
      } finally {
        stop()
      }
    } finally {
      restore()
      await deleteTestBlacklistSource(largeId)
      await deleteTestBlacklistSource(smallId)
    }
  })

  it('counts domainsAdded from the rows the insert actually returns', async () => {
    const suffix = sourceNameSuffix()
    const kept = `kept-${suffix}.example`
    const added = `added-${suffix}.example`
    const name = `added-count-${suffix}`
    const sourceId = await createTestBlacklistSource({
      type: 'url',
      name,
      url: 'https://example.com/added-count.txt',
    })
    await insertTestDomainBlacklist(kept, name)
    const lastModifiedAt = new Date('2025-01-01T00:00:00.000Z')
    try {
      const result = await syncDomainsWithDatabase(
        sourceId,
        new Response(`${kept}\n${added}\n`),
        'url',
        {
          etag: '"list-v2"',
          lastModifiedAt,
        },
      )
      expect(result.domainsAdded).toBe(1)
      await expect(listBlacklistDomainsBySource(sourceId)).resolves.toEqual(
        [added, kept].toSorted(),
      )
      await expect(getTestBlacklistMembershipDiffAppliedAt(sourceId)).resolves.toBeInstanceOf(Date)
      await expect(getSourceCacheHeaders(sourceId)).resolves.toMatchObject({
        etag: '"list-v2"',
        last_modified_at: lastModifiedAt,
      })
    } finally {
      await deleteTestBlacklistSource(sourceId)
    }
  })

  it('rebuilds the diff when another sync commits between preparation and the source lock', async () => {
    const suffix = sourceNameSuffix()
    const first = `first-${suffix}.example`
    const second = `second-${suffix}.example`
    const sourceId = await createTestBlacklistSource({
      type: 'url',
      name: `concurrent-${suffix}`,
      url: 'https://example.com/concurrent.txt',
    })
    // The competing sync commits after this sync prepared its diff and before it takes the source
    // lock, so the xmin check must reject the stale diff instead of unioning both feeds.
    const restore = beforePostgresTransactionQueryForTest(
      'syncDomainsWithDatabase:sourceType',
      () => true,
      async () => {
        await syncDomainsWithDatabase(sourceId, new Response(`${second}\n`), 'url')
      },
    )
    try {
      await syncDomainsWithDatabase(sourceId, new Response(`${first}\n`), 'url')
      await expect(listBlacklistDomainsBySource(sourceId)).resolves.toEqual([first])
    } finally {
      restore()
      await deleteTestBlacklistSource(sourceId)
    }
  })
})

function sourceNameSuffix(): string {
  return Array.from(crypto.randomUUID().replaceAll('-', ''), digit =>
    String.fromCodePoint(97 + Number.parseInt(digit, 16)),
  ).join('')
}
