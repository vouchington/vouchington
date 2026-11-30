import { afterEach, describe, expect, it, vi } from 'vitest'
import { VitestNoSkipsReporter, ciReporters } from 'vouchington-tooling/vitest-diagnostics'
import { vitestCiReporterOptions } from './vitest-ci-reporter-options.mts'

describe('CI whole-test skip acceptance', () => {
  afterEach(() => vi.unstubAllEnvs())

  it.each(['', '1'])('includes the gate in normal CI and Storybook browser mode %s', browser => {
    vi.stubEnv('VITEST_CI_REPORTERS', 'run')
    vi.stubEnv('VITEST_STORYBOOK_BROWSER', browser)
    const reporters = ciReporters(vitestCiReporterOptions)
    if (!Array.isArray(reporters)) throw new Error('CI reporter array missing')
    expect(reporters.filter(r => r instanceof VitestNoSkipsReporter)).toHaveLength(1)
    expect(reporters).toContain('junit')
  })
})

describe('CI timings report', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.resetModules()
  })

  // resetModules gives the re-imported options their own copy of the class, so compare by name.
  const isTimingsReporter = (reporter: unknown) =>
    reporter instanceof Object && reporter.constructor.name === 'VitestModuleTimingsReporter'

  async function reportersFor(file: string) {
    vi.stubEnv('VITEST_TIMINGS_REPORT_FILE', file)
    vi.stubEnv('VITEST_CI_REPORTERS', 'run')
    vi.resetModules()
    const { vitestCiReporterOptions: options } = await import('./vitest-ci-reporter-options.mts')
    const reporters = ciReporters(options)
    if (!Array.isArray(reporters)) throw new Error('CI reporter array missing')
    return reporters
  }

  it('adds the module timings reporter when the shard records timings', async () => {
    const reporters = await reportersFor('timings.json')
    expect(reporters.filter(r => isTimingsReporter(r))).toHaveLength(1)
  })

  it('adds no timings reporter without a requested file', async () => {
    const reporters = await reportersFor('')
    expect(reporters.filter(r => isTimingsReporter(r))).toEqual([])
  })
})
