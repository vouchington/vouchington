import { afterEach, describe, expect, it, vi } from 'vitest'

async function loadReporter() {
  vi.resetModules()
  return import('./scenario-failures.mts')
}

describe('continueAfterFailure', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('runs every scenario and reports each failure in one error', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const { continueAfterFailure, assertNoScenarioFailures } = await loadReporter()
    const ran: string[] = []

    await continueAfterFailure('first', async () => {
      ran.push('first')
      throw new Error('first broke')
    })
    await continueAfterFailure('second', async () => {
      ran.push('second')
    })
    await continueAfterFailure('third', async () => {
      ran.push('third')
      throw new Error('third broke')
    })

    expect(ran).toEqual(['first', 'second', 'third'])
    expect(() => assertNoScenarioFailures()).toThrow(
      '2 EXPLAIN scenario failure(s) [first, third] and 0 run check failure(s)',
    )
  })

  it('reports run check errors with no scenario failure', async () => {
    const { assertNoScenarioFailures } = await loadReporter()
    expect(() => assertNoScenarioFailures([new Error('manifest mismatch')])).toThrow(
      '0 EXPLAIN scenario failure(s) [] and 1 run check failure(s)',
    )
  })

  it('passes when nothing failed', async () => {
    const { continueAfterFailure, assertNoScenarioFailures } = await loadReporter()
    await continueAfterFailure('only', async () => {})

    expect(() => assertNoScenarioFailures()).not.toThrow()
  })

  it('reports the seeds of its scenario when a nested capture fails', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const { continueAfterFailure } = await loadReporter()
    const { timeSeed } = await import('./seed-diagnostics.mts')

    await continueAfterFailure('scenario', async () => {
      await timeSeed('seedA', [], async () => 1)
      await continueAfterFailure('scenario-capture', async () => {
        throw new Error('57014')
      })
    })

    // This file runs without a database (backend-no-data-unit-tests.mts), so the relation sizes
    // are covered by seed-diagnostics.test.mts, which has one.
    const lines = error.mock.calls.map(call => String(call[0]))
    expect(lines.some(line => /scenario-capture seed seedA took \d+ms$/.test(line))).toBe(true)
  })
})
