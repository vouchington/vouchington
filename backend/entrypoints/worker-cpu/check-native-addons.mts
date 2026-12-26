// Exercise the packaged native binding with one synthetic embedding.
import { processEmbeddingBatch } from '@jongleberry/vurst-ai'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const directory = await mkdtemp(join(tmpdir(), 'worker-cpu-embedding-'))
try {
  const manifestPath = join(directory, 'manifest.csv')
  const inputPath = join(directory, 'results.jsonl')
  const row = {
    key: 'post:smoke',
    response: { embedding: { values: Array(1536).fill(1) }, tokenCount: 1 },
  }
  await Promise.all([
    writeFile(manifestPath, `smoke,${'1'.repeat(64)}\n`),
    writeFile(inputPath, JSON.stringify(row)),
  ])
  const result = await processEmbeddingBatch({
    inputPaths: [inputPath],
    manifestPath,
    outputDirectory: directory,
    jobType: 'posts',
    records: 1,
    chunkSize: 1,
  })
  if (result.failedRows !== 0 || result.files.length !== 1 || result.files[0]?.rows !== 1) {
    throw new Error('Unexpected vurst-ai embedding batch output')
  }
  console.log('✓ vurst-ai processed one embedding')
} finally {
  await rm(directory, { recursive: true, force: true })
}
