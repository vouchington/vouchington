#!/usr/bin/env node
// Run with node backend/check-gemini-batch.mts <model> in an initialized backend with
// gemini-text.enabled on locally. Never submit a paid job from this smoke check.
import { randomUUID } from 'node:crypto'
import { installFakeVertex } from '../dev/fake-vertex.mts'
import { shutdownDataStoresForOneOffCommand } from '@data-stores/graceful-shutdown'
import { submitGeminiTextBatch, pollGeminiTextBatch } from '@services/embeddings-batch/gemini-text'

export async function checkGeminiBatch(model: string | undefined) {
  if (!model) throw new Error('Pass the Gemini model to check')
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

if (import.meta.main) {
  try {
    console.log(await checkGeminiBatch(process.argv[2]))
  } finally {
    await shutdownDataStoresForOneOffCommand()
  }
}
