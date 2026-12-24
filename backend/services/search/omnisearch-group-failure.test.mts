import { beforeAll, describe, expect, it } from 'vitest'
import type { PrivateUser } from '@services/users/types'
import { createTestUser } from '@voucha/test-helpers'
import { OMNISEARCH_GROUPS, searchOmnisearch } from './omnisearch.mts'

// PostgreSQL refuses a null character in text, so every query that reads it fails for real.
const UNREADABLE = 'abc\0def'

describe('searchOmnisearch when a search fails', () => {
  let currentUser: PrivateUser

  beforeAll(async () => {
    currentUser = await createTestUser()
  })

  it.each(OMNISEARCH_GROUPS)('throws when only %s was asked for', async group => {
    await expect(
      searchOmnisearch({ currentUser, textSearchQuery: UNREADABLE, group }),
    ).rejects.toMatchObject({ code: '22021' })
  })

  it('returns the combined search with the failed groups empty', async () => {
    const result = await searchOmnisearch({ currentUser, textSearchQuery: UNREADABLE })
    expect(result).toMatchObject({ people: [], sources: [], lists: [] })
  })
})
