import { createTestUser } from '@voucha/test-helpers'
import { observeTestPostgresClientQueries } from '@voucha/test-helpers/postgres-query-pool-observer'
import { describe, expect, it } from 'vitest'
import { getPostFeedIds } from '../get-ids.mts'

describe('post feed id plan mode', () => {
  it('reads with a custom plan on the read pool', async () => {
    const viewer = await createTestUser()

    const { queries } = await observeTestPostgresClientQueries(() => getPostFeedIds(viewer))

    const statements = queries.filter(query =>
      /withCustomPlan|getPostFeedIds/.test(query.text),
    )
    expect(statements.map(query => query.pool)).toEqual(['read', 'read'])
    expect(statements[0]?.text).toContain("'force_custom_plan'")
    expect(statements[1]?.text).toContain('/* getPostFeedIds */')
  })
})
