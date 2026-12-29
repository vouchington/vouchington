import { describe, expect, it } from 'vitest'
import { SWEEP_PARTS, sweepSpecName } from '../playwright/helpers/route-sweep/catalog.mts'
import { checkSweepSpecs } from './check-route-sweep-inventory.mts'

describe('route sweep spec inventory', () => {
  const specs = SWEEP_PARTS.map(sweepSpecName)

  it('accepts every part once in any order', () => {
    expect(checkSweepSpecs(specs.toReversed())).toEqual([])
  })

  it('reports a missing spec', () => {
    expect(checkSweepSpecs(specs.slice(1))).toEqual([
      'Missing route sweep spec: route-sweep-1.spec.mts',
    ])
  })

  it('reports an extra spec', () => {
    expect(checkSweepSpecs([...specs, 'route-sweep-0.spec.mts'])).toEqual([
      'Unexpected route sweep spec: route-sweep-0.spec.mts',
    ])
  })

  it('reports a duplicate even when all parts are present', () => {
    expect(checkSweepSpecs([...specs, 'route-sweep-1.spec.mts'])).toEqual([
      'Duplicate route sweep spec: route-sweep-1.spec.mts',
    ])
  })
})
