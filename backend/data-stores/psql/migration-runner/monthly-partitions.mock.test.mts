import { createMonthlyPartitions as createPlatformMonthlyPartitions } from '@vouchington/postgres/partitions'
import { describe, expect, it, vi } from 'vitest'
import { createMonthlyPartitions } from './monthly-partitions.mts'

vi.mock(import('@vouchington/postgres/partitions'), { spy: true })

describe('monthly partition creation', () => {
  it('creates only the still-managed monthly partitions', async () => {
    const create = vi.mocked(createPlatformMonthlyPartitions)
    create.mockResolvedValueOnce(undefined)
    await createMonthlyPartitions()

    const tables = create.mock.lastCall?.[1].tables.map(({ table }) => table)
    expect(tables).toEqual(expect.arrayContaining(['crawls', 'crawl_chunks', 'rss_feed_crawls']))
    for (const retired of [
      'post_revisions',
      'topic_revisions',
      'post_clearance_changes',
      'community_post_review_changes',
    ]) {
      expect(tables).not.toContain(retired)
    }
  })
})
