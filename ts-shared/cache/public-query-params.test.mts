import { describe, expect, it } from 'vitest'
import contracts from '../../api-contracts/v1/request-contracts.json' with { type: 'json' }
import anonymous from '../../backend/api/statement-anonymous.json' with { type: 'json' }
import { PUBLIC_QUERY_PARAMS } from './public-query-params.mts'

describe('PUBLIC_QUERY_PARAMS', () => {
  it('retains every query property declared by an anonymous GET', () => {
    const missing: string[] = []
    for (const [key, operation] of Object.entries(contracts.operations)) {
      if (!key.startsWith('GET:') || !Object.hasOwn(anonymous, key.replace(':', ' '))) continue
      if (!('query' in operation)) continue
      for (const name of Object.keys(operation.query.properties)) {
        if (!PUBLIC_QUERY_PARAMS.has(name)) missing.push(`${key} ?${name}`)
      }
    }
    expect(missing).toEqual([])
  })
})
