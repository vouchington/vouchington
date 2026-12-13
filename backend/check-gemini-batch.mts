#!/usr/bin/env node
// Run with node backend/check-gemini-batch.mts <model> in an initialized backend with
// gemini-text.enabled on locally. Never submit a paid job from this smoke check.
import { randomUUID } from 'node:crypto'
import metadata from './package.json' with { type: 'json' }

async function checkGeminiBatch(model: string) {
  const { installFakeVertex } = await import('../dev/fake-vertex.mts')
  const { submitGeminiTextBatch, pollGeminiTextBatch } =
    await import('@services/embeddings-batch/gemini-text')
  const restore = installFakeVertex()
  try {
    const request = {
      instructions: 'Return the number one.',
      input: 'One',
      schemaName: 'one',
      schema: { type: 'integer' },
      maxOutputTokens: 32,
      parse(value: unknown) {
        if (value !== 1) throw new Error('Unexpected smoke check result')
        return value
      },
    }
    const batch = { id: randomUUID(), model, requests: new Map([['one', request]]) }
    const name = await submitGeminiTextBatch(batch)
    const job = await pollGeminiTextBatch(batch, name)
    if (!job.results) throw new Error('Fake Vertex job did not complete')
    for await (const row of job.results) {
      if ('error' in row) throw new Error('Fake Vertex rejected a row', { cause: row.error })
      return row.result
    }
    throw new Error('Fake Vertex returned no rows')
  } finally {
    restore()
  }
}

export async function runGeminiBatchCli(
  args: string[],
  output: Pick<Console, 'log' | 'error'>,
  shutdown: () => Promise<void>,
) {
  const flag = args.find(arg => arg.startsWith('-'))
  if (flag === '--help' || flag === '-h') {
    output.log(
      'Usage: check-gemini-batch <model>\nRun a local fake Vertex batch with gemini-text.enabled on.\n  -h, --help  Show usage\n  --version   Show version',
    )
    return 0
  }
  if (flag === '--version') {
    output.log(metadata.version)
    return 0
  }
  const [model] = args
  if (flag || !model || args.length !== 1) {
    output.error(flag ? 'Unknown option. See --help.' : 'Expected one Gemini model. See --help.')
    return 1
  }
  try {
    output.log(await checkGeminiBatch(model))
    return 0
  } finally {
    await shutdown()
  }
}

if (import.meta.main)
  process.exitCode = await runGeminiBatchCli(process.argv.slice(2), console, async () => {
    const { shutdownDataStoresForOneOffCommand } = await import('@data-stores/graceful-shutdown')
    await shutdownDataStoresForOneOffCommand()
  })
