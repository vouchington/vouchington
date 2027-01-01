import { describe, expect, it } from 'vitest'
import contracts from '../../api-contracts/v1/request-contracts.json' with { type: 'json' }
import anonymous from '../../backend/api/statement-anonymous.json' with { type: 'json' }
import { PUBLIC_QUERY_PARAMS } from './public-query-params.mts'

describe('PUBLIC_QUERY_PARAMS', () => {
  it('retains every query property declared by an anonymous GET', () => {
    // The bare referral-links route requires auth, but user_id enables a public lookup.
    const publicGets = new Set([...Object.keys(anonymous), 'GET /api/v1/referral-links'])
    const missing: string[] = []
    for (const [key, operation] of Object.entries(contracts.operations)) {
      if (!key.startsWith('GET:') || !publicGets.has(key.replace(':', ' '))) continue
      if (!('query' in operation)) continue
      for (const name of Object.keys(operation.query.properties)) {
        if (!PUBLIC_QUERY_PARAMS.has(name)) missing.push(`${key} ?${name}`)
      }
    }
    expect(missing).toEqual([])
  })
})
