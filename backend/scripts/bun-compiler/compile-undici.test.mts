import { describe, expect, it } from 'vitest'
import { assertInstalledUndici } from './compile-undici.mts'

describe('assertInstalledUndici', () => {
  it('names the modules that would get the built-in', () => {
    expect(() =>
      assertInstalledUndici('api', {
        'backend/a.mts': { imports: [{ path: 'undici', external: true }] },
        'backend/b.mts': { imports: [{ path: 'node_modules/undici/index.js' }] },
      }),
    ).toThrow(/^api would use Bun's built-in undici; .* in: backend\/a\.mts$/)
  })

  it('accepts a bundle that resolves undici to files', () => {
    expect(() =>
      assertInstalledUndici('api', {
        'backend/b.mts': { imports: [{ path: 'node_modules/undici/index.js' }] },
      }),
    ).not.toThrow()
  })
})
