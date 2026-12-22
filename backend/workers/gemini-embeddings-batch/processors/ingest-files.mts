import { createWriteStream } from 'node:fs'
import { mkdtemp, rm, statfs } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { processEmbeddingBatch } from '@jongleberry/vurst-ai'
import type { BatchJobType } from '@services/embeddings/batch/types'
import { downloadGcsObject } from '@services/embeddings-batch/gcs'
import { resultByteLimit } from '@services/embeddings-batch/orchestrator/result-limits'
import type { BatchResultSource } from '@services/embeddings-batch/orchestrator/result-source'

/** Keep staging private until every key and vector has been validated. */
export async function ingestResultFiles(
  source: BatchResultSource,
  manifest: { key: string; records: number },
  jobType: BatchJobType,
  apply: (path: string) => Promise<unknown>,
): Promise<void> {
  if (manifest.records !== source.records) throw new Error('Vertex batch record count changed')
  const directory = await mkdtemp(join(tmpdir(), 'vertex-results-'))
  try {
    const { records, objects, endpoint } = source
    const disk = await statfs(directory)
    // Budget 4 KiB per binary row plus the manifest. Bound decoded bytes too,
    // since GCS metadata can describe a gzip-encoded object.
    const available = disk.bavail * disk.bsize - records * (4096 + 256)
    if (objects.reduce((total, item) => total + item.size, 0) > available)
      throw new Error('Insufficient disk space for Vertex results')
    const manifestPath = join(directory, 'manifest.csv')
    await downloadFile(manifestPath, endpoint, manifest.key, records * 256)
    let remaining = Math.min(resultByteLimit(records), available)
    const inputPaths: string[] = []
    for (const object of objects) {
      const path = join(directory, `${inputPaths.length}.jsonl`)
      // oxlint-disable-next-line no-await-in-loop -- one active GCS body and shared decoded byte budget.
      remaining = await downloadFile(path, endpoint, object.name, remaining, object.generation)
      inputPaths.push(path)
    }
    const { files } = await processEmbeddingBatch({
      inputPaths,
      manifestPath,
      outputDirectory: directory,
      jobType,
      records,
      chunkSize: 1000,
    })
    for (const file of files) {
      // oxlint-disable-next-line no-await-in-loop -- one ordered COPY transaction at a time.
      await apply(file.path)
    }
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
}

async function downloadFile(
  path: string,
  endpoint: string,
  key: string,
  byteLimit: number,
  generation?: string,
) {
  const response = await downloadGcsObject(key, endpoint, generation)
  if (!response.body) throw new Error('Vertex result object has no body')
  let remaining = byteLimit
  await pipeline(
    Readable.fromWeb(response.body as Parameters<typeof Readable.fromWeb>[0]),
    async function* limitBytes(source: AsyncIterable<Uint8Array>) {
      for await (const chunk of source) {
        remaining -= chunk.byteLength
        if (remaining < 0) throw new Error('Vertex results exceeded the admitted byte bound')
        yield chunk
      }
    },
    createWriteStream(path, { flags: 'wx' }),
  )
  return remaining
}
