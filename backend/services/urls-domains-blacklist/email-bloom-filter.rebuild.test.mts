import { afterEach, describe, expect, it, vi } from 'vitest'
import { ValkeyBloomFilter } from '@data-stores/valkey'
import { observeTestPostgresClientQueries } from '@voucha/test-helpers'
import {
  createTestBlacklistSource,
  deleteTestBlacklistSource,
  insertTestDomainBlacklist,
} from '@voucha/test-helpers/entities/domain-blacklists'
import { rebuildEmailBloomFilter } from './email-bloom-filter.mts'

describe('email blocklist rebuild', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('streams email-feed domains from the replica and leaves out URL-feed domains', async () => {
    const suffix = sourceNameSuffix()
    const emailDomain = `rebuild-email-${suffix}.example`
    const urlDomain = `rebuild-url-${suffix}.example`
    const emailSource = `rebuild-email-${suffix}`
    const urlSource = `rebuild-url-${suffix}`
    const emailSourceId = await createTestBlacklistSource({
      type: 'email',
      name: emailSource,
      url: 'https://example.com/rebuild-email.txt',
    })
    const urlSourceId = await createTestBlacklistSource({
      type: 'url',
      name: urlSource,
      url: 'https://example.com/rebuild-url.txt',
    })
    // The filter is shared with other test processes, so the write fails before it can change it.
    const refused = new Error('filter write refused')
    const onBatch = vi.fn<(batch: string[]) => void>()
    vi.spyOn(ValkeyBloomFilter.prototype, 'rebuildFromStream').mockImplementation(async batches => {
      for await (const batch of batches) onBatch(batch)
      throw refused
    })
    try {
      await insertTestDomainBlacklist(emailDomain, emailSource)
      await insertTestDomainBlacklist(urlDomain, urlSource)

      // Another test process may have just changed the blocklist, which would make the rebuild wait.
      const later = Date.now() + 60 * 60 * 1000
      vi.spyOn(Date, 'now').mockReturnValue(later)
      const { queries } = await observeTestPostgresClientQueries(() =>
        expect(rebuildEmailBloomFilter()).rejects.toBe(refused),
      )

      expect(onBatch.mock.calls.flat(2).filter(domain => domain.includes(suffix))).toEqual([
        emailDomain,
      ])
      const pools = queries
        .filter(query => query.text.includes('emailBlocklistBatchesFromDb'))
        .map(query => query.pool)
      expect(pools).toEqual(['read'])
    } finally {
      await deleteTestBlacklistSource(emailSourceId)
      await deleteTestBlacklistSource(urlSourceId)
    }
  })
})

// domain_blocklist_sources.name only allows lowercase letters and hyphens.
function sourceNameSuffix(): string {
  return Array.from(crypto.randomUUID().replaceAll('-', ''), digit =>
    String.fromCodePoint(97 + Number.parseInt(digit, 16)),
  ).join('')
}
