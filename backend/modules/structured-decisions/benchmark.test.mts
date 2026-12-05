import { mkdtemp, readFile, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { runStructuredDecisionsBenchmark } from './benchmark.mts'

const benchmarkEnv = {
  OPENAI_API_KEY: 'test-key',
  STRUCTURED_DECISIONS_JEV_INPUT_PER_MILLION_USD: '1',
  STRUCTURED_DECISIONS_JEV_OUTPUT_PER_MILLION_USD: '0',
  STRUCTURED_DECISIONS_CURRENT_INPUT_PER_MILLION_USD: '2',
  STRUCTURED_DECISIONS_CURRENT_CACHED_INPUT_PER_MILLION_USD: '0.5',
  STRUCTURED_DECISIONS_CURRENT_OUTPUT_PER_MILLION_USD: '3',
  STRUCTURED_DECISIONS_CURRENT_REASONING_PER_MILLION_USD: '4',
  STRUCTURED_DECISIONS_CURRENT_CACHE_HIT_RATE: '0.5',
  STRUCTURED_DECISIONS_CURRENT_OUTPUT_TOKENS_PER_CALL: '10',
  STRUCTURED_DECISIONS_CURRENT_REASONING_TOKENS_PER_CALL: '20',
  STRUCTURED_DECISIONS_CURRENT_CONTEXT_GROWTH_TOKENS_PER_ITERATION: '30',
  STRUCTURED_DECISIONS_BENCHMARK_TRIALS: '1',
  STRUCTURED_DECISIONS_BENCHMARK_DYNAMIC_COUNTS: '25',
} satisfies NodeJS.ProcessEnv

describe('runStructuredDecisionsBenchmark', () => {
  const directories: string[] = []

  afterEach(async () => {
    await Promise.all(
      directories.splice(0).map(directory => rm(directory, { recursive: true, force: true })),
    )
  })

  it('asks OpenAI Decisions and writes a private report', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'voucha-tmp-decisions-benchmark-'))
    directories.push(directory)
    const outputPath = join(directory, 'report.json')
    const urls: string[] = []

    await runStructuredDecisionsBenchmark(
      { ...benchmarkEnv, STRUCTURED_DECISIONS_BENCHMARK_OUTPUT: outputPath },
      async url => {
        urls.push(url)
        throw new Error('benchmark stopped')
      },
    )

    expect(urls.length).toBeGreaterThan(0)
    expect(urls.every(url => url === 'https://api.openai.com/v1/decisions')).toBe(true)
    expect((await stat(outputPath)).mode & 0o777).toBe(0o600)
    const report = JSON.parse(await readFile(outputPath, 'utf8')) as {
      termination?: { kind?: string }
      series?: unknown[]
    }
    expect(report.termination?.kind).toBe('measured-first-failure')
    expect(report.series?.length).toBeGreaterThan(0)
  })
})
