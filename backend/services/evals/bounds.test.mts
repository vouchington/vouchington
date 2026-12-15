import { randomUUID } from 'node:crypto'
import type { QueryExecutor } from '@data-stores/psql'
import { describe, expect, it, vi } from 'vitest'
import { boundsForCandidate, loadEffectiveBoundsForPrompts } from './bounds.mts'
import type { EffectiveBounds } from './run-types.mts'

type MockBoundRow = {
  prompt_version_id: string
  candidate_id: string
  threshold_id: string
  topic_id: string | null
  story_id: string | null
  topic_slug: string | null
  lower: number
  upper: number
}

describe('eval candidate bounds', () => {
  it('isolates candidate-ID lookups from colliding keys and Object.prototype keys', async () => {
    const idA = randomUUID()
    const idB = randomUUID()
    const promptId = randomUUID()
    const classifierId = randomUUID()
    const query = vi.fn<(text: string, values?: unknown[]) => Promise<{ rows: MockBoundRow[] }>>(
      async () => ({
        rows: [
          {
            prompt_version_id: promptId,
            candidate_id: idA,
            threshold_id: randomUUID(),
            topic_id: null,
            story_id: null,
            topic_slug: null,
            lower: 0.1,
            upper: 0.7,
          },
          {
            prompt_version_id: promptId,
            candidate_id: idB,
            threshold_id: randomUUID(),
            topic_id: null,
            story_id: null,
            topic_slug: null,
            lower: 0.2,
            upper: 0.9,
          },
        ],
      }),
    ) as unknown as QueryExecutor

    const boundsByPrompt = await loadEffectiveBoundsForPrompts({
      query,
      classifierId,
      communityId: null,
      prompts: [
        { id: promptId, candidate_kind: 'topic', lower_threshold: 0.25, upper_threshold: 0.75 },
      ],
      cases: [
        {
          candidate_snapshot: [
            { key: 'alias', candidateId: idA },
            { key: idA, candidateId: idB },
            { key: 'dup', candidateId: idA },
            { key: 'dup', candidateId: idB },
          ],
        },
      ],
    })
    const bounds = boundsByPrompt.get(promptId)!
    expect(boundsForCandidate(bounds, 'alias', idA)).toEqual({ lower: 0.1, upper: 0.7 })
    expect(boundsForCandidate(bounds, idA, idB)).toEqual({ lower: 0.2, upper: 0.9 })
    expect(boundsForCandidate(bounds, 'dup', idA)).toEqual({ lower: 0.1, upper: 0.7 })
    expect(boundsForCandidate(bounds, 'dup', idB)).toEqual({ lower: 0.2, upper: 0.9 })
    expect(boundsForCandidate(bounds, 'constructor')).toEqual(bounds.default)
    expect(boundsForCandidate(bounds, 'toString')).toEqual(bounds.default)
    expect(boundsForCandidate(bounds, 'alias', 'toString')).toEqual(bounds.default)

    const legacyCrossKey: EffectiveBounds = {
      default: { lower: 0.25, upper: 0.75 },
      candidates: {
        alias: { lower: 0.1, upper: 0.7, candidate_id: idA },
        [idA]: { lower: 0.2, upper: 0.9, candidate_id: idB },
      },
    }
    expect(boundsForCandidate(legacyCrossKey, 'alias', idA)).toEqual({ lower: 0.1, upper: 0.7 })
  })

  it('sends only candidateId tokens when candidateId is explicit so key UUIDs do not match', async () => {
    const idA = randomUUID()
    const idB = randomUUID()
    const promptId = randomUUID()
    const queryMock = vi.fn<
      (text: string, values?: unknown[]) => Promise<{ rows: MockBoundRow[] }>
    >(async () => ({
      rows: [
        {
          prompt_version_id: promptId,
          candidate_id: idA,
          threshold_id: randomUUID(),
          topic_id: null,
          story_id: null,
          topic_slug: null,
          lower: 0.15,
          upper: 0.85,
        },
      ],
    }))

    const boundsByPrompt = await loadEffectiveBoundsForPrompts({
      query: queryMock as unknown as QueryExecutor,
      classifierId: randomUUID(),
      communityId: null,
      prompts: [
        { id: promptId, candidate_kind: 'topic', lower_threshold: 0.25, upper_threshold: 0.75 },
      ],
      cases: [{ candidate_snapshot: [{ key: idB, candidateId: idA }] }],
    })

    const params = (queryMock.mock.calls[0] as unknown[] | undefined)?.[1] as unknown[]
    expect(params.slice(3, 8)).toEqual([[idA], [], [], [], 1])
    expect(boundsForCandidate(boundsByPrompt.get(promptId)!, idB, idA)).toEqual({
      lower: 0.15,
      upper: 0.85,
    })
  })

  it('binds key-only candidates without a threshold row using prompt defaults while skipping explicit IDs without overrides', async () => {
    const idA = randomUUID()
    const idB = randomUUID()
    const promptId = randomUUID()
    const queryMock = vi.fn<
      (text: string, values?: unknown[]) => Promise<{ rows: MockBoundRow[] }>
    >(async () => ({
      rows: [
        {
          prompt_version_id: promptId,
          candidate_id: idA,
          threshold_id: null as unknown as string,
          topic_id: null,
          story_id: null,
          topic_slug: null,
          lower: 0.25,
          upper: 0.75,
        },
        {
          prompt_version_id: promptId,
          candidate_id: idB,
          threshold_id: null as unknown as string,
          topic_id: null,
          story_id: null,
          topic_slug: null,
          lower: 0.25,
          upper: 0.75,
        },
      ],
    }))

    const bounds = (
      await loadEffectiveBoundsForPrompts({
        query: queryMock as unknown as QueryExecutor,
        classifierId: randomUUID(),
        communityId: null,
        prompts: [
          { id: promptId, candidate_kind: 'topic', lower_threshold: 0.25, upper_threshold: 0.75 },
        ],
        cases: [
          {
            candidate_snapshot: [{ key: idA }, { key: 'explicit', candidateId: idB }],
          },
        ],
      })
    ).get(promptId)!

    expect(bounds.candidates).toEqual({
      [idA]: { lower: 0.25, upper: 0.75, candidate_id: idA },
    })
    expect(bounds.by_candidate_id).toBeUndefined()
  })
})
