import { describe, expect, it, vi } from 'vitest'
import { beginTransaction, type QueryExecutor, type TransactionQuery } from '@data-stores/psql'
import type { SQLStatement } from 'sql-template-strings'
import { createPlaywrightSeedQuery, seedPlaywrightFixtures } from './playwright-seed-data.mts'

describe('createPlaywrightSeedQuery', () => {
  it('annotates fixture SQL and preserves values and the transaction client', async () => {
    const client = {} as TransactionQuery['client']
    const query = Object.assign(vi.fn<QueryExecutor>().mockResolvedValue(makeEmptyQueryResult()), {
      client,
    }) as unknown as TransactionQuery
    const seedQuery = createPlaywrightSeedQuery(query)

    await seedQuery('SELECT $1::int', [1])

    expect(seedQuery.client).toBe(client)
    expect(query).toHaveBeenCalledWith('/* seedPlaywrightTestData */ SELECT $1::int', [1])
  })

  it('rejects structured statements so an unannotated query cannot bypass the boundary', async () => {
    const query = Object.assign(vi.fn<QueryExecutor>(), {
      client: {} as TransactionQuery['client'],
    }) as unknown as TransactionQuery
    const seedQuery = createPlaywrightSeedQuery(query)

    const structured = { text: 'SELECT 1', values: [] } as unknown as SQLStatement
    await expect(seedQuery(structured)).rejects.toThrow(
      'Playwright seed queries must be SQL strings',
    )
  })
})

function makeEmptyQueryResult(): Awaited<ReturnType<QueryExecutor>> {
  return {
    command: 'SELECT',
    fields: [],
    oid: 0,
    rowCount: 0,
    rows: [],
  }
}

describe('seedPlaywrightFixtures', () => {
  it('reseeds a fixture landing page without removing another page sharing its URL', async () => {
    await using transaction = await beginTransaction()
    const query = createPlaywrightSeedQuery(transaction)
    await seedPlaywrightFixtures(transaction)
    const {
      rows: [page],
    } = await query<{ id: string }>(`
      INSERT INTO user_landing_pages (user_id, title, slug)
      VALUES ('00000000-0000-0000-0000-000000000001', 'Independent', 'independent')
      RETURNING id`)
    const urlId = '019c64e6-b510-7000-b000-000000000001'
    await query(
      `
      INSERT INTO user_landing_page_items (landing_page_id, item_type, sort_order, link_label, url_id)
      VALUES ('019c64e6-b550-7000-b000-000000000001', 'link', 2, 'Fixture', $1),
             ($2, 'link', 0, 'Independent', $1)`,
      [urlId, page.id],
    )

    await seedPlaywrightFixtures(transaction)

    const { rows } = await query(
      'SELECT landing_page_id FROM user_landing_page_items WHERE url_id = $1',
      [urlId],
    )
    expect(rows).toEqual([{ landing_page_id: page.id }])
  })
})
