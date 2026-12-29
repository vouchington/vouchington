import { describe, expect, it } from 'vitest'
import { declaredResponseContracts } from './declared-response-contracts.mts'
import { findUndeclaredFields } from './response-contract-fields.mts'

// Route shape => why arbitrary top-level keys are part of the public protocol.
const openGetResponses: ReadonlyMap<string, string> = new Map()

describe('GET success contracts', () => {
  it('only explicitly justified GET replies accept arbitrary top-level fields', () => {
    const open = [...declaredResponseContracts()]
      .filter(
        ([key, nodes]) =>
          key.startsWith('GET:') &&
          nodes.some(
            node => findUndeclaredFields([node], { __undeclared_probe__: null }).length === 0,
          ),
      )
      .map(([key]) => key)
    for (const reason of openGetResponses.values()) expect(reason.trim()).not.toBe('')
    expect(open.toSorted()).toEqual([...openGetResponses.keys()].toSorted())
  })
})
