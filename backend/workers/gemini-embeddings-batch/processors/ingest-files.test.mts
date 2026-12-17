import { readFile, stat } from 'node:fs/promises'
import { describe, expect, it } from 'vitest'
import { createVertexHttpFixture } from '@voucha/test-helpers/vertex-http'
import { snapshotVertexOutput } from '@services/embeddings-batch/orchestrator/result-source'
import { ingestResultFiles } from './ingest-files.mts'

const firstManifestRow = `first,${'10'.repeat(32)}`

describe('Vertex embedding file ingestion', () => {
  it('captures pages once, ignores empty shards, and downloads each pinned generation once', async () => {
    const fixture = createVertexHttpFixture()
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
      const source = await snapshotVertexOutput('gs://synthetic-embeddings/output/', undefined, 2)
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

  const failedRows = [
    JSON.stringify({ key: 'topic:second', status: 'INVALID_ARGUMENT' }),
    JSON.stringify({ instance: { key: 'topic:third' }, error: { message: 'invalid input' } }),
  ].join('\n')
  const failedManifest = [`second,${'20'.repeat(32)}`, `third,${'30'.repeat(32)}`]

  it('copies exactly the successful row when Vertex returns both failure formats', async () => {
    const expected: Buffer[] = []
    await runOneShard(success('first'), async path => {
      expected.push(await readFile(path))
    })
    expect(expected).toHaveLength(1)

    const copied: Buffer[] = []
    await runOneShard(
      success('first') + failedRows,
      async path => {
        copied.push(await readFile(path))
      },
      [firstManifestRow, ...failedManifest],
    )
    expect(copied).toEqual(expected)
  })

  it('completes without COPY when every Vertex row failed', async () => {
    const paths: string[] = []
    await runOneShard(
      failedRows,
      async path => {
        paths.push(path)
      },
      failedManifest,
    )
    expect(paths).toEqual([])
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
})

function success(id: string) {
  return `${JSON.stringify({
    key: `topic:${id}`,
    response: {
      embedding: { values: Array.from({ length: 1536 }, () => 0.125) },
      tokenCount: '7',
    },
  })}\n`
}

async function runOneShard(
  body: string,
  apply: (path: string) => Promise<void>,
  manifest = [firstManifestRow],
) {
  const records = manifest.length
  const fixture = createVertexHttpFixture()
  const endpoint = 'https://storage.googleapis.com'
  const bucket = fixture.agent.get(endpoint)
  bucket
    .intercept({ method: 'GET', path: /manifest.csv.*alt=media/ })
    .reply(200, manifest.join('\n'))
  bucket.intercept({ method: 'GET', path: /a.jsonl.*generation=1/ }).reply(200, body)
  await fixture.run(() =>
    ingestResultFiles(
      {
        objects: [{ name: 'output/a.jsonl', generation: '1', size: 1 }],
        records,
        endpoint,
      },
      { key: 'manifest.csv', records },
      'topics',
      apply,
    ),
  )
}
