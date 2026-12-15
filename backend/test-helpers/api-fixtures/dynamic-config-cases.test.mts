import { describe, expect, it } from 'vitest'
import { dynamicConfigApiFixtureCases } from './dynamic-config-cases.mts'

describe('Dynamic Config API fixtures', () => {
  it('publishes Dynamic Config cases with developer authorization', () => {
    const authenticatedCases = dynamicConfigApiFixtureCases.filter(fixture =>
      fixture.path.startsWith('/api/v1/dynamic-config/'),
    )

    expect(authenticatedCases).not.toHaveLength(0)
    expect(authenticatedCases.every(fixture => fixture.auth === 'fixture-developer')).toBe(true)
    expect(dynamicConfigApiFixtureCases.map(fixture => fixture.id)).toEqual(
      expect.arrayContaining([
        'native.dynamic-config.namespaces.developer',
        'native.dynamic-config.namespace.typed',
        'native.dynamic-config.update.changed',
        'native.dynamic-config.update.no-op',
        'native.dynamic-config.history.default',
        'native.feature-flags.default',
      ]),
    )
  })
})
