import { describe, expect, it, vi } from 'vitest'

describe('API app in development', () => {
  it('warns about a worker secret that is missing or too short', async () => {
    vi.stubEnv('NODE_ENV', 'development')
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})

    try {
      for (const secret of ['', 'short']) {
        vi.resetModules()
        vi.stubEnv('CF_WORKER_SECRET', secret)
        await import('./app.mts')
      }

      expect(warn.mock.calls.map(([message]) => message)).toEqual(
        expect.arrayContaining([
          'CF_WORKER_SECRET not set — origin validation disabled (dev)',
          'CF_WORKER_SECRET is too short (minimum 32 characters) — origin validation degraded (dev)',
        ]),
      )
    } finally {
      warn.mockRestore()
      vi.unstubAllEnvs()
    }
  })
})
