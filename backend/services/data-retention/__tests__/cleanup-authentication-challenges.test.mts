import { randomUUID } from 'node:crypto'
import {
  putAuthenticationChallenge,
  readAuthenticationChallenge,
} from '@services/authentication-challenges'
import { describe, expect, it } from 'vitest'
import {
  beginTransaction,
  createTestExpiryWindow,
  insertTestRetentionChallenge,
  resetTestRetentionCursor,
  testRetentionRowExists,
} from '@voucha/test-helpers'
import { cleanupAuthenticationChallenges } from '../cleanup-auth-sessions.mts'

const DAY_MS = 24 * 60 * 60 * 1000

describe('authentication challenge retention', () => {
  it('deletes an abandoned challenge and keeps one reissued for the same key', async () => {
    const window = createTestExpiryWindow()
    await using query = await beginTransaction()
    await resetTestRetentionCursor(query, 'authentication_challenges')
    const reissuedKey = `test-retention:${randomUUID()}`
    const abandoned = await insertTestRetentionChallenge(query, window.firstEligibleDate)
    await insertTestRetentionChallenge(query, window.secondEligibleDate, reissuedKey)
    await putAuthenticationChallenge(reissuedKey, 'reissued', 300, { query })

    const result = await cleanupAuthenticationChallenges({
      batchSize: 10,
      maxBatches: 1,
      lowerBoundDate: window.lowerBoundDate,
      now: new Date(window.upperBoundDate.getTime() + DAY_MS),
      borrowedQuery: query,
    })

    expect(result).toEqual({ deleted: 1, hasMore: false, continuation: null })
    expect(await testRetentionRowExists(query, 'authentication_challenges', abandoned)).toBe(false)
    await expect(readAuthenticationChallenge(reissuedKey, { query })).resolves.toBe('reissued')
  })
})
