import { streamBatchResults } from './results.mts'
import { afterEach, describe, expect, it } from 'vitest'
import { mintUuidv7 } from '@modules/utils/ids'
import { createVertexHttpFixture } from '@voucha/test-helpers/vertex-http'
import {
  cleanupTestEmbeddingsBatches,
  insertTestEmbeddingsBatch,
} from '@voucha/test-helpers/entities/gemini-embeddings-batches'
import { getBatchResultSource } from './result-source.mts'
import { ingestResultFiles } from './ingest-files.mts'
import { readFile, stat } from 'node:fs/promises'

describe('Vertex result generation-pinned GCS streams', () => {
  const batches: string[] = []
  async function insertBatch(outputGcsUri?: string, records = 2) {
    const id = mintUuidv7()
    batches.push(id)
    await insertTestEmbeddingsBatch({
      id,
      records,
      vertexState: 'JOB_STATE_SUCCEEDED',
      batchData: outputGcsUri ? { outputGcsUri } : {},
    })
    return id
  }
  afterEach(() => cleanupTestEmbeddingsBatches(batches.splice(0)))

  it('rejects absent output and a foreign bucket before HTTP', async () => {
    const fixture = createVertexHttpFixture()
    const absent = await insertBatch()
    const foreign = await insertBatch('gs://other-bucket/output/')
    await fixture.run(async () => {
      await expect(getBatchResultSource(mintUuidv7())).rejects.toThrow('output GCS URI')
      await expect(getBatchResultSource(absent)).rejects.toThrow('output GCS URI')
      await expect(getBatchResultSource(foreign)).rejects.toThrow('configured batch bucket')
    })
  })

  it.each([
    [{}, 'no output objects'],
    [{ items: [{ name: 'output/a.jsonl', generation: 1, size: '20' }] }, 'generation'],
    [{ items: [{ name: 'other/a.jsonl', generation: '1', size: '20' }] }, 'job prefix'],
    [{ items: [{ name: 'output/a.jsonl', generation: '1', size: '999999999' }] }, 'byte bound'],
    [
      {
        items: Array.from({ length: 2 }, () => ({
          name: 'output/a.jsonl',
          generation: '1',
          size: '20',
        })),
      },
      'Duplicate',
    ],
  ])('rejects invalid result metadata before downloading rows: %j', async (listing, error) => {
    const fixture = createVertexHttpFixture()
    const id = await insertBatch('gs://synthetic-embeddings/output/')
    fixture.agent
      .get('https://storage.googleapis.com')
      .intercept({ method: 'GET', path: /\/storage\/v1\/b\/synthetic-embeddings\/o\?/ })
      .reply(200, listing)
    await fixture.run(async () => {
      await expect(getBatchResultSource(id)).rejects.toThrow(error)
    })
  })

  it('captures pages once, ignores empty shards, and downloads each pinned generation once', async () => {
    const fixture = createVertexHttpFixture()
    const id = await insertBatch('gs://synthetic-embeddings/output/')
    const bucket = fixture.agent.get('https://storage.googleapis.com')
    bucket.intercept({ method: 'GET', path: /\/o\?(?!.*pageToken=)/ }).reply(200, {
      items: [
        { name: 'output/a.jsonl', generation: '9007199254740993', size: '21' },
        { name: 'output/ignored.json' },
        { name: 'output/empty.jsonl', generation: '2', size: '0' },
      ],
      nextPageToken: 'synthetic-next',
    })
    bucket
      .intercept({ method: 'GET', path: /[?&]pageToken=synthetic-next(?:&|$)/ })
      .reply(200, { items: [{ name: 'output/b.jsonl', generation: '3', size: '22' }] })
    bucket
      .intercept({
        method: 'GET',
        path: '/storage/v1/b/synthetic-embeddings/o/output%2Fa.jsonl?alt=media&generation=9007199254740993',
      })
      .reply(200, success('first'))
    bucket
      .intercept({
        method: 'GET',
        path: '/storage/v1/b/synthetic-embeddings/o/output%2Fb.jsonl?alt=media&generation=3',
      })
      .reply(200, success('second'))
    bucket
      .intercept({ method: 'GET', path: /manifest.csv.*alt=media/ })
      .reply(200, `first,${'12'.repeat(32)}\nsecond,${'ab'.repeat(32)}`)
    await fixture.run(async () => {
      const source = await getBatchResultSource(id)
      expect(source.objects.map(object => object.generation)).toEqual(['9007199254740993', '3'])
      const paths: string[] = []
      await ingestResultFiles(source, { key: 'manifest.csv', records: 2 }, 'topics', async path => {
        paths.push(path)
        const data = await readFile(path)
        expect(data.subarray(0, 6).toString()).toBe('PGCOPY')
        expect(data.toString('hex')).toContain('12'.repeat(32))
        expect(data.toString('hex')).toContain('ab'.repeat(32))
      })
      expect(paths).toHaveLength(1)
      await expect(stat(paths[0]!)).rejects.toMatchObject({ code: 'ENOENT' })
    })
  })

  it.each([
    ['empty', '', 'missing submitted rows'],
    ['duplicate', success('first') + success('first'), 'duplicate'],
    ['foreign', success('wrong'), 'duplicate'],
    ['invalid JSON', 'not json', 'line'],
    ['oversized line', ' '.repeat(256 * 1024 + 1), 'line'],
    ['wrong type', success('first').replace('topic:', 'image:'), 'Unexpected'],
    ['invalid vector', '{"key":"topic:first","response":{"embedding":{"values":[]}}}', '1536'],
  ])('rejects %s before any COPY', async (_case, body, message) => {
    const paths: string[] = []
    await expect(
      runOneShard(body, async path => {
        paths.push(path)
      }),
    ).rejects.toThrow(new RegExp(message, 'i'))
    expect(paths).toEqual([])
  })

  it('removes local files on a failed COPY and propagates the error for retry', async () => {
    const paths: string[] = []
    await expect(
      runOneShard(success('first'), async path => {
        paths.push(path)
        throw new Error('COPY failed')
      }),
    ).rejects.toThrow('COPY failed')
    expect(paths).toHaveLength(1)
    await expect(stat(paths[0]!)).rejects.toMatchObject({ code: 'ENOENT' })
  })
  it.each([
    ['{"key":"a"}\n{"key":"b"}\n', 'record count'],
    ['not json\n', 'JSON'],
    [' '.repeat(256 * 1024 + 1), 'line'],
  ])(
    'rejects malformed or excessive output at the streamed HTTP boundary',
    async (body, message) => {
      const fixture = createVertexHttpFixture()
      fixture.agent
        .get('https://storage.googleapis.com')
        .intercept({
          method: 'GET',
          path: '/storage/v1/b/synthetic-embeddings/o/output%2Fa.jsonl?alt=media&generation=1',
        })
        .reply(200, body)
      await fixture.run(async () => {
        const source = {
          objects: [{ name: 'output/a.jsonl', generation: '1', size: 1 }],
          records: 1,
          endpoint: 'https://storage.googleapis.com',
        }
        await expect(collect(streamBatchResults(source))).rejects.toThrow(message)
      })
    },
  )
})

async function collect<T>(source: AsyncIterable<T>): Promise<T[]> {
  const rows: T[] = []
  for await (const row of source) rows.push(row)
  return rows
}

function success(id: string) {
  return `${JSON.stringify({
    key: `topic:${id}`,
    response: {
      embedding: { values: Array.from({ length: 1536 }, () => 0.125) },
      tokenCount: '7',
    },
  })}\n`
}

async function runOneShard(body: string, apply: (path: string) => Promise<void>) {
  const fixture = createVertexHttpFixture()
  const endpoint = 'https://storage.googleapis.com'
  const bucket = fixture.agent.get(endpoint)
  bucket
    .intercept({ method: 'GET', path: /manifest.csv.*alt=media/ })
    .reply(200, `first,${'10'.repeat(32)}`)
  bucket.intercept({ method: 'GET', path: /a.jsonl.*generation=1/ }).reply(200, body)
  await fixture.run(() =>
    ingestResultFiles(
      {
        objects: [{ name: 'output/a.jsonl', generation: '1', size: 1 }],
        records: 1,
        endpoint,
      },
      { key: 'manifest.csv', records: 1 },
      'topics',
      apply,
    ),
  )
}
