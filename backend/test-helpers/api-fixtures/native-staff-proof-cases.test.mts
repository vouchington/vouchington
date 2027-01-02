import { validateApiResponseContract } from '@voucha/test-helpers/api-response-contract'
import { describe, expect, it } from 'vitest'
import { apiFixtureCases } from './cases.mts'
import { backendResponseContracts } from './response-contracts.mts'

describe('native staff proof', () => {
  it('binds the staff verify request to the displayed review token and sorted rating facts', () => {
    const state = apiFixtureCases.find(c => c.id === 'native.posts.staff-proof.review')!
    const verify = apiFixtureCases.find(c => c.id === 'native.posts.staff-proof.verify')!
    const proofId = '70000000-0000-7000-8000-000000005544'
    expect(validateApiResponseContract('GET:/api/v1/posts/:postId/proof', state.body)).toBeNull()
    expect(state).toMatchObject({
      auth: 'fixture-admin',
      body: {
        hasProof: true,
        proofId,
        proofFacts: JSON.stringify([
          null,
          [
            { rating: 3, topic_id: '70000000-0000-7000-8000-000000005545' },
            { rating: 5, topic_id: '70000000-0000-7000-8000-000000005546' },
          ],
        ]),
        canVerify: true,
        proofVerified: false,
      },
    })
    expect(verify).toMatchObject({
      auth: 'fixture-admin',
      method: 'POST',
      path: `${state.path}/verify`,
      status: 204,
      body: null,
    })
    expect(verify.requestBody).toEqual({ proofId })
  })

  it('describes a staff proof download as binary without a JSON example', () => {
    const key = 'GET:/api/v1/posts/:postId/proof/file'
    expect(backendResponseContracts[key]).toMatchObject({
      mediaType: 'application/octet-stream',
      schema: { root: { format: 'binary', type: 'string' } },
    })
    expect(apiFixtureCases.filter(c => c.backendResponseContractKey === key)).toEqual([])
  })
})
