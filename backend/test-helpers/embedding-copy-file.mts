import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { processEmbeddingBatch } from '@jongleberry/vurst-ai'
import type { WorkerResultJobType } from './gemini-worker-results.mts'
import { onTestFinished } from 'vitest'

type EmbeddingRow = {
  entity_id: string
  embedding: number[]
} & ({ content_sha256: Buffer; input_token_count: number | null } | { image_sha_256: Buffer })

const keyPrefixes = {
  topics: 'topic',
  posts: 'post',
  rss_feed_items: 'rss_feed_item',
  crawl_chunks: 'crawl_chunk',
  images: 'image',
} satisfies Record<WorkerResultJobType, string>

export async function embeddingCopyFile(
  jobType: WorkerResultJobType,
  rows: EmbeddingRow[],
): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), 'embedding-copy-'))
  onTestFinished(() => rm(directory, { recursive: true, force: true }))
  if (rows.length === 0) {
    // The batch processor emits no file for zero results. Exercise the writer
    // with a valid binary COPY header (no extensions) and the -1 trailer.
    const empty = join(directory, 'empty.copy')
    await writeFile(empty, Buffer.from('5047434f50590aff0d0a000000000000000000ffff', 'hex'))
    return empty
  }
  const manifestPath = join(directory, 'manifest.csv')
  const inputPath = join(directory, 'results.jsonl')
  const manifest = rows.map(row => {
    const hash = 'image_sha_256' in row ? row.image_sha_256 : row.content_sha256
    return `${row.entity_id},${hash.toString('hex')}`
  })
  const results = rows.map(row =>
    JSON.stringify({
      key: `${keyPrefixes[jobType]}:${row.entity_id}`,
      response: {
        embedding: { values: row.embedding },
        tokenCount: 'input_token_count' in row ? (row.input_token_count ?? undefined) : undefined,
      },
    }),
  )
  await Promise.all([
    writeFile(manifestPath, manifest.join('\n')),
    writeFile(inputPath, results.join('\n')),
  ])
  const { files } = await processEmbeddingBatch({
    inputPaths: [inputPath],
    manifestPath,
    outputDirectory: directory,
    jobType,
    records: rows.length,
    chunkSize: rows.length,
  })
  const [file] = files
  if (!file || files.length !== 1 || file.rows !== rows.length)
    throw new Error('Incomplete embedding fixture')
  return file.path
}
