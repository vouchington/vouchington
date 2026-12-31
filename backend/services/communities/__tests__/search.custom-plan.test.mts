import { createRandomString, createTestUser } from '@voucha/test-helpers'
import { observeTestPostgresClientQueries } from '@voucha/test-helpers/postgres-query-pool-observer'
import { describe, expect, it } from 'vitest'
import { searchCommunities, searchCommunityIds } from '../search.mts'

describe('community search plan mode', () => {
  it.each(['searchCommunities', 'searchCommunityIds'] as const)(
    'reads with a custom plan on the read pool in %s',
    async name => {
      const options = { search: createRandomString(8), limit: 1 }

      const { queries } = await observeTestPostgresClientQueries<unknown>(() =>
        name === 'searchCommunities' ? searchCommunities(options) : searchCommunityIds(options),
      )

      const statements = queries.filter(query =>
        /withCustomPlan|searchCommunities/.test(query.text),
      )
      expect(statements.map(query => query.pool)).toEqual(['read', 'read'])
      expect(statements[0]?.text).toContain("'force_custom_plan'")
      expect(statements[1]?.text).toContain('/* searchCommunities */')
    },
  )

  it("opens no transaction for a signed-in viewer's writer read", async () => {
    const viewer = await createTestUser()

    const { queries } = await observeTestPostgresClientQueries(() =>
      searchCommunities({ currentUser: viewer, search: createRandomString(8), limit: 1 }),
    )

    expect(queries.filter(query => query.text.includes('withCustomPlan'))).toEqual([])
  })
})
