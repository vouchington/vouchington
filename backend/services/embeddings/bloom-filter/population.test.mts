import { randomBytes } from 'node:crypto'
import { beforeAll, describe, expect, it, onTestFinished } from 'vitest'
import {
  readBloomTestPageSize,
  recordedBloomKeys,
  withRecordedBloomRebuild,
} from '@voucha/test-helpers/bloom-rebuild-recording'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { insertTestEmbeddings } from '@voucha/test-helpers/entities/embeddings'
import { rejectPostgresReadForTest } from '@voucha/test-helpers/injected-failures'
import { geminiEmbeddingsBatchConfig } from '../batch/config.mts'
import { EMBEDDING_BLOOM_READY_KEY } from './bloom-filter.mts'
import { rebuildEmbeddingBloomFilter } from './population.mts'

const FILTER = { name: 'gemini-embedding-2', readyKey: EMBEDDING_BLOOM_READY_KEY }

describe('embedding Bloom rebuild pages', () => {
  const hashes = Array.from({ length: 5 }, () => randomBytes(32))
  const hex = hashes.map(hash => hash.toString('hex'))

  beforeAll(async () => {
    await insertTestEmbeddings(hashes.map(content_sha256 => ({ content_sha256 })))
  })

  function usePageSize(size: number) {
    onTestFinished(
      overrideDynamicConfigFieldsForTest(geminiEmbeddingsBatchConfig, {
        bloom_population_batch_size: size,
      }),
    )
  }

  it('writes every content hash once while holding no connection', async () => {
    const pageSize = await readBloomTestPageSize('embeddings')
    usePageSize(pageSize)
    await withRecordedBloomRebuild(FILTER, async steps => {
      await rebuildEmbeddingBloomFilter()

      expect(recordedBloomKeys(steps, hex)).toEqual(hex.toSorted())
      const adds = steps.filter(step => step.command === 'add')
      expect(adds.length).toBeGreaterThan(1)
      expect(Math.max(...adds.map(step => step.keys.length))).toBeLessThanOrEqual(pageSize)
      expect(steps.map(step => step.command)).toEqual([
        'reserve',
        ...adds.map(() => 'add'),
        'rename',
        'ready',
      ])
      expect(steps.map(step => step.held)).toEqual(steps.map(() => 0))
    })
  })

  it('discards the build when a later page fails', async () => {
    usePageSize(1)
    onTestFinished(
      rejectPostgresReadForTest(
        'readEmbeddingHashBloomPage',
        new Error('later page failed'),
        undefined,
        values => values[0] !== '',
      ),
    )
    await withRecordedBloomRebuild(FILTER, async steps => {
      await expect(rebuildEmbeddingBloomFilter()).rejects.toThrow('later page failed')
      expect(steps.map(step => step.command)).toEqual(['reserve', 'add', 'discard'])
    })
  })
})
