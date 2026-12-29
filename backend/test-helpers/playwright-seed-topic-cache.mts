import type { TransactionQuery } from '@data-stores/psql'
import { getTopicCacheKeys } from '../services/entity-cache/keys.mts'
import { invalidateResolvedTopicKeysStrict } from '../services/entity-cache/invalidate-strict.mts'

// Match the seed's conflict targets. Feed and podcast upserts can replace a slug by ID,
// while card and feed cleanup can delete a different owner of the reserved slug.
const seedKeys = [
  'chase-sapphire-preferred',
  'american-express-gold',
  'capital-one-venture',
  'chase-sapphire-referral',
  'chase-sapphire-referral-picks',
  'chase-ultimate-rewards',
  'chase-sapphire-preferred-status',
  'groceries',
  'test-news-source',
  'credit-card-news',
  'doctor-of-credit-news',
  '019c64e6-f8a0-7000-a000-000000000001',
  '019c64e6-f8a0-7000-a000-000000000002',
  '019c64e6-f8a0-7000-a000-000000000003',
  '019c64e6-f8e0-7000-8000-000000000002',
  '019c64e6-f8e0-7000-8000-000000000003',
  'mainstream-media',
  'public-media',
  'corporate-media',
  'blog',
  'aggregator',
  'forum',
  'ugc-platform',
  'review',
]

export async function capturePlaywrightTopicKeys(query: TransactionQuery) {
  // Hostname cleanup can also detach topics outside the reserved set.
  const { rows } = await query<{ id: string }>(
    `/* capturePlaywrightTopicKeys */ SELECT id FROM topics WHERE hostname_id IN (
      SELECT id FROM url_hostnames WHERE hostname IN
        ('example.com', 'test.org', 'blocked-site.com', 'www.doctorofcredit.com', 'thepointsguy.com')
    )`,
  )
  const previous = await getTopicCacheKeys(
    seedKeys,
    rows.map(row => row.id),
  )
  return async () => {
    await invalidateResolvedTopicKeysStrict([...previous, ...(await getTopicCacheKeys(seedKeys))])
  }
}
