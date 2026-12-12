import { describe, expect, it, onTestFinished, vi } from 'vitest'
import metadata from './package.json' with { type: 'json' }
import { runGeminiBatchCli } from './check-gemini-batch.mts'

import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { geminiTextConfig } from '@services/ai-usage/gemini-config'

function command() {
  const output = { log: vi.fn<Console['log']>(), error: vi.fn<Console['error']>() }
  const shutdown = vi.fn<() => Promise<void>>().mockResolvedValue(undefined)
  return { output, shutdown, run: (args: string[]) => runGeminiBatchCli(args, output, shutdown) }
}

describe('local Gemini batch smoke check', () => {
  it.each(['--help', '-h', '--version'])('answers %s without running the batch', async flag => {
    const { output, shutdown, run } = command()

    expect(await run([flag])).toBe(0)
    const usage = expect.stringContaining('Usage: check-gemini-batch')
    expect(output.log).toHaveBeenCalledExactlyOnceWith(
      flag === '--version' ? metadata.version : usage,
    )
    expect(shutdown).not.toHaveBeenCalled()
    expect(output.error).not.toHaveBeenCalled()
  })

  it.each([[], ['--typo'], ['model', '--typo'], ['first', 'second']])(
    'rejects invalid arguments %#',
    async (...args) => {
      const { output, shutdown, run } = command()

      expect(await run(args)).toBe(1)
      expect(output.error).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('--help'))
      expect(output.log).not.toHaveBeenCalled()
      expect(shutdown).not.toHaveBeenCalled()
    },
  )

  it('reads a fake prediction with batch usage and restores the environment', async () => {
    onTestFinished(overrideDynamicConfigFieldsForTest(geminiTextConfig, { enabled: true }))
    const original = process.env.VERTEX_PROJECT_ID
    const { output, shutdown, run } = command()
    expect(await run(['gemini-3.5-flash'])).toBe(0)
    expect(shutdown).toHaveBeenCalledOnce()
    expect(output.log).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        serviceTier: 'batch',
        output: 1,
        usage: expect.objectContaining({ inputTokens: 1, outputTokens: 1 }),
      }),
    )
    expect(process.env.VERTEX_PROJECT_ID).toBe(original)
  })
})
