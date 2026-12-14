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
    expect(tables?.toSorted()).toEqual(['crawl_chunks', 'crawls', 'rss_feed_crawls'])
  })
})
