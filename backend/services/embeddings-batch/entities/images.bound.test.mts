import { createTestUser, insertTestImage } from '@voucha/test-helpers'
import { withTrackedPostgresCheckouts } from '@voucha/test-helpers/postgres-checkouts'
import type { EmbeddingScanCursor } from '@queues/gemini-embeddings-batch/types'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { streamPendingImages } from './images.mts'
import type { PendingScanOptions } from './scan-options.mts'

type Progress = { hasMore: boolean; cursor?: EmbeddingScanCursor }

describe('pending image pages', () => {
  /** Four pending images, newest first: the order the scan takes them in. */
  let ids: string[]
  const sweepStartedAt = new Date(Date.now() + 60_000).toISOString()

  beforeAll(async () => {
    const owner = await createTestUser()
    const inserted: string[] = []
    for (const _ of [0, 1, 2, 3]) inserted.push(await insertTestImage(owner.id))
    ids = inserted.toReversed()
  })

  /** Takes images, stopping after `stopAfter`, and returns them with each completion report. */
  async function take(
    options: PendingScanOptions & { stopAfter?: number; onImage?: () => void },
  ): Promise<{ seen: string[]; completions: Progress[] }> {
    const { stopAfter, onImage, ...scanOptions } = options
    const seen: string[] = []
    const onComplete = vi.fn<(result: Progress) => void>()
    for await (const image of streamPendingImages({
      imageIds: ids,
      limits: { batchSize: 1, maxRows: 10 },
      ...scanOptions,
      onComplete,
    })) {
      seen.push(image.id)
      onImage?.()
      if (seen.length === stopAfter) break
    }
    return { seen, completions: onComplete.mock.calls.map(([result]) => result) }
  }

  it('holds no connection while the consumer works on a replayed or scanned image', async () => {
    await withTrackedPostgresCheckouts(async checkouts => {
      const heldAtImage = vi.fn<(held: number) => void>()
      const { seen } = await take({
        cursor: { sweepStartedAt, pendingImageIds: [ids[0]!, ids[1]!] },
        limits: { batchSize: 2, maxRows: 10 },
        onImage: () => heldAtImage(checkouts.held()),
      })
      expect(seen).toEqual(ids)
      expect(heldAtImage.mock.calls).toEqual([[0], [0], [0], [0]])
      expect(checkouts.total()).toBeGreaterThan(1)
    })
  })

  it.each([
    { maxRows: 3, hasMore: true },
    { maxRows: 4, hasMore: false },
  ])('reports hasMore $hasMore after a scan capped at $maxRows of 4', async cap => {
    const { seen, completions } = await take({
      cursor: { sweepStartedAt },
      limits: { batchSize: 2, maxRows: cap.maxRows },
    })
    expect(seen).toEqual(ids.slice(0, cap.maxRows))
    expect(completions).toEqual([
      { hasMore: cap.hasMore, cursor: { sweepStartedAt, afterId: ids[cap.maxRows - 1] } },
    ])
  })

  it('resumes after the last image a stopped scan took, even the final one', async () => {
    for (const stopAfter of [2, 4]) {
      const { completions } = await take({ cursor: { sweepStartedAt }, stopAfter })
      expect(completions).toEqual([
        { hasMore: true, cursor: { sweepStartedAt, afterId: ids[stopAfter - 1] } },
      ])
    }
    const resumed = await take({ cursor: { sweepStartedAt, afterId: ids[1] } })
    expect(resumed.seen).toEqual(ids.slice(2))
    expect(resumed.completions).toEqual([
      { hasMore: false, cursor: { sweepStartedAt, afterId: ids[3] } },
    ])
  })

  it('keeps the rest of a partly taken replay for the next run', async () => {
    const pendingImageIds = [ids[0]!, ids[2]!, ids[3]!]
    const stopped = await take({ cursor: { sweepStartedAt, pendingImageIds }, stopAfter: 1 })
    expect(stopped.seen).toEqual([ids[0]])
    expect(stopped.completions).toEqual([
      { hasMore: true, cursor: { sweepStartedAt, pendingImageIds: [ids[2], ids[3]] } },
    ])
    const resumed = await take({ cursor: stopped.completions[0]!.cursor })
    // The replay comes first; the scan then takes every other image, including the taken one.
    expect(resumed.seen).toEqual([ids[2], ids[3], ids[0], ids[1]])
  })

  it('reports a replay that filled the row cap and leaves the scan for later', async () => {
    const { seen, completions } = await take({
      cursor: { sweepStartedAt, pendingImageIds: [ids[1]!, ids[2]!] },
      limits: { batchSize: 1, maxRows: 2 },
    })
    expect(seen).toEqual([ids[1], ids[2]])
    expect(completions).toEqual([
      { hasMore: true, cursor: { sweepStartedAt, pendingImageIds: [] } },
    ])
  })
})
