import { describe, expect, it } from 'vitest'
import { createPartitionRetirementFailureFixture } from '@voucha/test-helpers/partition-retirement-failure'
import {
  concurrentRetirementCandidate,
  createConcurrentRetirementFixture,
} from '@voucha/test-helpers/concurrent-partition-retirement'
import { sentryCaptureExceptionMock } from '../../../test-helpers/vitest.setup.sentry-mock.mts'
import { beginTransaction } from '@voucha/test-helpers'
import { listMonthlyDropCandidates } from './monthly-partition-candidates.mts'
import {
  cleanupPartitions,
  retireMonthlyPartitionCandidate,
  retirePartitionsSequentially,
} from './monthly-partitions.mts'

const now = new Date('2026-10-23T00:00:00.000Z')

const sweepCandidate = {
  table: 'crawls',
  partition: 'crawls__p_2026_01',
  upperBound: new Date('2026-02-01T00:00:00.000Z'),
}

describe('monthly partition retirement', () => {
  it('commits a sibling insert while concurrent retirement waits for an existing reader', async () => {
    const fixture = await createConcurrentRetirementFixture()
    const reader = await fixture.openReader()
    const retirement = retireMonthlyPartitionCandidate(
      concurrentRetirementCandidate,
      new Date(),
      500,
    )
    let siblingId: string
    try {
      await expect.poll(fixture.pending).toBe(true)
      siblingId = await fixture.insertSibling()
    } finally {
      await reader[Symbol.asyncDispose]()
      await retirement
    }
    await expect(retirement).resolves.toMatchObject({ outcome: 'dropped' })
    await expect(fixture.retiredTableExists()).resolves.toBe(false)
    await expect(fixture.siblingExists(siblingId)).resolves.toBe(true)
  })

  it('finalizes a pending detach on retry after the original command is canceled', async () => {
    const fixture = await createConcurrentRetirementFixture()
    const reader = await fixture.openReader()
    const retire = () =>
      retireMonthlyPartitionCandidate(concurrentRetirementCandidate, new Date(), 500)
    const interrupted = retire()
    try {
      await expect.poll(fixture.pending).toBe(true)
      await expect(fixture.cancelDetach()).resolves.toBe(true)
      await expect(interrupted).resolves.toMatchObject({ reason: 'retirement-error' })
      await expect(fixture.pending()).resolves.toBe(true)
    } finally {
      await reader[Symbol.asyncDispose]()
      await interrupted
    }
    await expect(retire()).resolves.toMatchObject({ outcome: 'dropped' })
    await expect(fixture.retiredTableExists()).resolves.toBe(false)
  })

  it('rediscovers and drops a detached child after an interrupted drop', async () => {
    const fixture = await createConcurrentRetirementFixture()
    await expect(
      retireMonthlyPartitionCandidate(
        concurrentRetirementCandidate,
        new Date(),
        500,
        undefined,
        undefined,
        undefined,
        fixture.refuseDrop,
      ),
    ).resolves.toMatchObject({ reason: 'retirement-error' })
    await expect(fixture.retiredTableExists()).resolves.toBe(true)
    await expect(fixture.pending()).resolves.toBeUndefined()
    await expect(
      listMonthlyDropCandidates(undefined, 1, {
        priority: 2,
        partition: 'session_referral_attributions__p_1990_12',
      }),
    ).resolves.toMatchObject({ candidates: [concurrentRetirementCandidate] })
    await expect(
      retireMonthlyPartitionCandidate(concurrentRetirementCandidate, new Date(), 500),
    ).resolves.toMatchObject({ outcome: 'dropped' })
  })

  it('finishes one partition transaction before starting the next', async () => {
    const firstStarted = Promise.withResolvers<void>()
    const finishFirst = Promise.withResolvers<void>()
    const started: string[] = []
    const second = { ...sweepCandidate, partition: 'crawls__p_2026_02' }
    const running = retirePartitionsSequentially([sweepCandidate, second], async partition => {
      started.push(partition.partition)
      if (partition.partition === sweepCandidate.partition) {
        firstStarted.resolve()
        await finishFirst.promise
      }
      return { table: partition.table, partition: partition.partition, outcome: 'refused' }
    })
    try {
      await firstStarted.promise
      expect(started).toEqual([sweepCandidate.partition])
    } finally {
      finishFirst.resolve()
    }
    await expect(running).resolves.toHaveLength(2)
    expect(started).toEqual([sweepCandidate.partition, second.partition])
  })

  it('reads one catalog page at a time using its durable keyset position', async () => {
    await using query = await beginTransaction()
    const first = await listMonthlyDropCandidates(query, 1)
    expect(first.candidates).toHaveLength(1)
    expect(first.hasMore).toBe(true)
    expect(first.nextCursor).toBeDefined()
    const second = await listMonthlyDropCandidates(query, 1, first.nextCursor)
    expect(second.candidates).toHaveLength(1)
    expect(second.candidates[0]?.partition).not.toBe(first.candidates[0]?.partition)
  })

  it('discovers managed children in dependency order from the live catalog', async () => {
    await using query = await beginTransaction()
    const { candidates } = await listMonthlyDropCandidates(query)
    const chunkIndices = candidates.flatMap((candidate, index) =>
      candidate.table === 'crawl_chunks' ? [index] : [],
    )
    const crawlIndices = candidates.flatMap((candidate, index) =>
      candidate.table === 'crawls' ? [index] : [],
    )

    expect(chunkIndices.length).toBeGreaterThan(0)
    expect(crawlIndices.length).toBeGreaterThan(0)
    expect(chunkIndices.at(-1)!).toBeLessThan(crawlIndices[0]!)
    expect(candidates.every(candidate => candidate.upperBound instanceof Date)).toBe(true)
  })

  it('refuses all managed children without detaching them when the window has not elapsed', async () => {
    const page = await cleanupPartitions(new Date('1900-01-01T00:00:00.000Z'), {
      feedbackBatchSize: 500,
    })

    expect(page.outcomes.length).toBeGreaterThan(0)
    expect(page.outcomes.every(outcome => outcome.outcome === 'refused')).toBe(true)
    expect(page.outcomes.every(outcome => outcome.reason === 'inside-retention')).toBe(true)
  })

  it('refuses retirement and rolls back owned writes when acquiring its lock fails', async () => {
    const partition = 'crawls__p_1800_01'
    const fixture = await createPartitionRetirementFailureFixture()

    await expect(
      retireMonthlyPartitionCandidate(
        {
          table: 'crawls',
          partition,
          upperBound: new Date('1800-02-01T00:00:00.000Z'),
        },
        now,
        500,
        fixture.begin,
      ),
    ).resolves.toEqual({
      table: 'crawls',
      partition,
      outcome: 'refused',
      reason: 'retirement-error',
    })
    expect(fixture.statements).toEqual([
      '/* cleanupPartitions:lockParent */ LOCK TABLE crawls IN ACCESS EXCLUSIVE MODE',
    ])
    await expect(fixture.readMarkdown()).resolves.toBe(fixture.originalMarkdown)
  })
  it('treats a NOWAIT lock conflict as a normal refusal without reporting it', async () => {
    const partition = 'community_post_review_changes__p_1999_12'
    const fixture = await createPartitionRetirementFailureFixture({
      lockStatementPrefix: '/* cleanupPartitions:lockReference */',
      failure: Object.assign(new Error('lock unavailable'), { code: '55P03' }),
    })
    const captureOffset = sentryCaptureExceptionMock.mock.calls.length

    await expect(
      retireMonthlyPartitionCandidate(
        {
          table: 'community_post_review_changes',
          partition,
          upperBound: new Date('2000-01-01T00:00:00.000Z'),
        },
        new Date('2013-01-15T00:00:00.000Z'),
        500,
        fixture.begin,
      ),
    ).resolves.toEqual({
      table: 'community_post_review_changes',
      partition,
      outcome: 'refused',
      reason: 'lock-contention',
    })
    expect(fixture.statements).toEqual([
      '/* cleanupPartitions:lockReference */ LOCK TABLE communities, community_post_reviews, retained_user_identities IN ACCESS EXCLUSIVE MODE NOWAIT',
    ])
    expect(sentryCaptureExceptionMock.mock.calls).toHaveLength(captureOffset)
    await expect(fixture.readMarkdown()).resolves.toBe(fixture.originalMarkdown)
  })
})
