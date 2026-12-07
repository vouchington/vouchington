import { afterEach, describe, expect, it, vi } from 'vitest'

async function load() {
  vi.resetModules()
  return import('./seed-diagnostics.mts')
}

describe('seed diagnostics', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('prints nothing when no seed ran', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const { reportSeedDiagnostics } = await load()
    await reportSeedDiagnostics('scenario')
    expect(error).not.toHaveBeenCalled()
  })

  it('reports each seed, including one that threw, with relation sizes', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const { timeSeed, reportSeedDiagnostics } = await load()
    await timeSeed('seedA', ['pg_class'], async () => 1)
    await expect(
      timeSeed('seedB', ['pg_class'], async () => {
        throw new Error('57014')
      }),
    ).rejects.toThrow('57014')
    await reportSeedDiagnostics('scenario')
    const lines = error.mock.calls.map(call => String(call[0]))
    expect(lines[0]).toMatch(/^\[explain-seed-diagnostics\] scenario seed seedA took \d+ms$/)
    expect(lines[1]).toMatch(/seed seedB failed after \d+ms$/)
    expect(lines[2]).toMatch(
      /^\[explain-seed-diagnostics\] scenario pg_class relpages=\d+ reltuples=\d+$/,
    )
  })

  it('forgets the seeds of an earlier scenario', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const { timeSeed, reportSeedDiagnostics, resetSeedDiagnostics } = await load()
    await timeSeed('seedA', [], async () => 1)
    resetSeedDiagnostics()
    await reportSeedDiagnostics('scenario')
    expect(error).not.toHaveBeenCalled()
  })
})
