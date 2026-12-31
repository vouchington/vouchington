import { validateApiResponseContract } from '@voucha/test-helpers/api-response-contract'
import { describe, expect, it } from 'vitest'
import { apiFixtureCases } from './cases.mts'

describe('native author proof status', () => {
  it.each([
    ['requested', false],
    ['attached', true],
  ] as const)(
    'publishes an author-only %s proof status without staff review data',
    (state, hasProof) => {
      const fixture = apiFixtureCases.find(c => c.id === `native.posts.author-proof.${state}`)!
      expect(fixture).toBeDefined()
      expect(
        validateApiResponseContract('GET:/api/v1/posts/:postId/proof', fixture.body),
      ).toBeNull()
      expect(fixture.body).toEqual({
        hasProof,
        proofRequestedUntil: hasProof ? null : '2026-01-04T00:00:00.000Z',
        proofVerified: false,
        proofId: null,
        proofFacts: null,
        canVerify: false,
        legalHold: false,
      })
    },
  )
})
