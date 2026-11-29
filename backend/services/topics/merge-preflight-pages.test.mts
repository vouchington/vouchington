import { describe, expect, it } from 'vitest'
import { createTestTopic, createTestUser } from '@voucha/test-helpers'
import {
  runTopicMergeCompatibilityTestPage,
  runTopicMergePriorityTestPage,
  seedTopicMergePreflightReferralLinks,
  seedTopicMergePriorityCategoryEdges,
} from '@voucha/test-helpers/entities/topic-merge-preflight'
import {
  seedTopicMergePreflightRetailerCountries,
  seedTopicMergePreflightRuleSets,
  seedTopicMergePreflightValuations,
} from '@voucha/test-helpers/entities/topic-merge-preflight-fixtures'

const compareUuid = (left: string, right: string): number =>
  left < right ? -1 : left > right ? 1 : 0

async function walkThreeCompatibilityPages(input: {
  sourceId: string
  destinationId: string
  position: number
}) {
  const cursors: (string | null)[] = []
  const errors: (string | null)[] = []
  const hasMoreFlags: boolean[] = []
  let cursor: string | null = null
  for (let step = 0; step < 3; step++) {
    const page = await runTopicMergeCompatibilityTestPage({
      sourceId: input.sourceId,
      destinationId: input.destinationId,
      position: input.position,
      cursor,
      limit: 2,
    })
    cursors.push(page.cursor)
    errors.push(page.errorCode)
    hasMoreFlags.push(page.hasMore)
    cursor = page.cursor
  }
  return { cursors, errors, hasMoreFlags }
}

describe('topic merge compatibility preflight pages', () => {
  it('walks three pages of user_referral_program_links in uuid order, skips tombstones for conflict, and detects a page-3 conflict', async () => {
    const admin = await createTestUser({ administrator: true })
    const source = await createTestTopic({ user: admin, topic_type: 'referral_program' })
    const destination = await createTestTopic({ user: admin, topic_type: 'referral_program' })
    const seeded = await seedTopicMergePreflightReferralLinks({
      userId: admin.id,
      sourceTopicId: source.id,
      destinationTopicId: destination.id,
      count: 5,
      tombstoneIndices: [0],
      destinationTombstoneMatchIndex: 0,
      destinationConflictIndex: 4,
    })
    try {
      const result = await walkThreeCompatibilityPages({
        sourceId: source.id,
        destinationId: destination.id,
        position: 1,
      })
      expect(result.cursors).toEqual([
        seeded.orderedIds[1],
        seeded.orderedIds[3],
        seeded.orderedIds[4],
      ])
      expect(result.hasMoreFlags).toEqual([true, true, false])
      expect(result.errors).toEqual([null, null, 'topic_merge_reference_conflict'])
    } finally {
      await seeded.cleanup()
    }
  })

  it('walks three pages of individual_rewards_program_point_valuations in uuid order without repeating or skipping rows', async () => {
    const admin = await createTestUser({ administrator: true })
    const source = await createTestTopic({ user: admin, topic_type: 'rewards_program' })
    const destination = await createTestTopic({ user: admin, topic_type: 'rewards_program' })
    const seeded = await seedTopicMergePreflightValuations({
      sourceTopicId: source.id,
      destinationTopicId: destination.id,
      count: 5,
      destinationConflictIndex: 4,
    })
    try {
      const result = await walkThreeCompatibilityPages({
        sourceId: source.id,
        destinationId: destination.id,
        position: 2,
      })
      expect(result.cursors).toEqual([
        seeded.orderedIds[1],
        seeded.orderedIds[3],
        seeded.orderedIds[4],
      ])
      expect(result.hasMoreFlags).toEqual([true, true, false])
      expect(result.errors).toEqual([null, null, 'topic_merge_reference_conflict'])
    } finally {
      await seeded.cleanup()
    }
  })

  it('walks three pages of retailer_countries in ascending smallint order and detects a tail conflict', async () => {
    const admin = await createTestUser({ administrator: true })
    const source = await createTestTopic({ user: admin })
    const destination = await createTestTopic({ user: admin })
    const seeded = await seedTopicMergePreflightRetailerCountries({
      sourceTopicId: source.id,
      destinationTopicId: destination.id,
      count: 5,
      destinationConflictIndex: 4,
    })
    try {
      const result = await walkThreeCompatibilityPages({
        sourceId: source.id,
        destinationId: destination.id,
        position: 3,
      })
      expect(result.cursors.map(Number)).toEqual([
        seeded.orderedIds[1],
        seeded.orderedIds[3],
        seeded.orderedIds[4],
      ])
      expect(result.hasMoreFlags).toEqual([true, true, false])
      expect(result.errors).toEqual([null, null, 'topic_merge_reference_conflict'])
    } finally {
      await seeded.cleanup()
    }
  })

  it('walks three pages of referral_program_topic_link_validation_rule_sets in uuid order and detects a tail conflict', async () => {
    const admin = await createTestUser({ administrator: true })
    const source = await createTestTopic({ user: admin, topic_type: 'referral_program' })
    const destination = await createTestTopic({ user: admin, topic_type: 'referral_program' })
    const seeded = await seedTopicMergePreflightRuleSets({
      sourceTopicId: source.id,
      destinationTopicId: destination.id,
      count: 5,
      destinationConflictIndex: 4,
    })
    try {
      const result = await walkThreeCompatibilityPages({
        sourceId: source.id,
        destinationId: destination.id,
        position: 4,
      })
      expect(result.cursors).toEqual([
        seeded.orderedIds[1],
        seeded.orderedIds[3],
        seeded.orderedIds[4],
      ])
      expect(result.hasMoreFlags).toEqual([true, true, false])
      expect(result.errors).toEqual([null, null, 'topic_merge_reference_conflict'])
    } finally {
      await seeded.cleanup()
    }
  })
})

describe('topic merge priority preflight pages', () => {
  it('walks three composite-key pages across both participants and single-key pages in PostgreSQL uuid order', async () => {
    const admin = await createTestUser({ administrator: true })
    const created = await Promise.all(
      Array.from({ length: 5 }, () => createTestTopic({ user: admin })),
    )
    const [firstParticipant, secondParticipant, objA, objB, objC] = created
      .map(topic => topic.id)
      .toSorted(compareUuid)
    const seeded = await seedTopicMergePriorityCategoryEdges({
      userId: admin.id,
      sourceTopicId: firstParticipant!,
      destinationTopicId: secondParticipant!,
      edges: [
        [secondParticipant!, objB!],
        [firstParticipant!, objC!],
        [firstParticipant!, objA!],
        [secondParticipant!, objA!],
        [firstParticipant!, objB!],
      ],
    })
    try {
      const participants = [secondParticipant!, firstParticipant!]
      const page1 = await runTopicMergePriorityTestPage({
        operationId: seeded.operationId,
        participantIds: participants,
        position: 0,
        cursorPageKey: null,
        cursorRowKey: null,
        limit: 2,
      })
      const page2 = await runTopicMergePriorityTestPage({
        operationId: seeded.operationId,
        participantIds: participants,
        position: 0,
        cursorPageKey: page1.cursorPageKey,
        cursorRowKey: page1.cursorRowKey,
        limit: 2,
      })
      const page3 = await runTopicMergePriorityTestPage({
        operationId: seeded.operationId,
        participantIds: participants,
        position: 0,
        cursorPageKey: page2.cursorPageKey,
        cursorRowKey: page2.cursorRowKey,
        limit: 2,
      })
      expect([page1, page2, page3]).toEqual([
        { hasMore: true, cursorPageKey: firstParticipant, cursorRowKey: objB, conflict: false },
        { hasMore: true, cursorPageKey: secondParticipant, cursorRowKey: objA, conflict: false },
        { hasMore: false, cursorPageKey: secondParticipant, cursorRowKey: objB, conflict: false },
      ])

      const single1 = await runTopicMergePriorityTestPage({
        operationId: seeded.operationId,
        participantIds: participants,
        position: 17,
        cursorPageKey: null,
        cursorRowKey: null,
        limit: 1,
      })
      const single2 = await runTopicMergePriorityTestPage({
        operationId: seeded.operationId,
        participantIds: participants,
        position: 17,
        cursorPageKey: single1.cursorPageKey,
        cursorRowKey: single1.cursorRowKey,
        limit: 1,
      })
      const single3 = await runTopicMergePriorityTestPage({
        operationId: seeded.operationId,
        participantIds: participants,
        position: 17,
        cursorPageKey: single2.cursorPageKey,
        cursorRowKey: single2.cursorRowKey,
        limit: 1,
      })
      expect([single1, single2, single3]).toEqual([
        {
          hasMore: true,
          cursorPageKey: firstParticipant,
          cursorRowKey: firstParticipant,
          conflict: false,
        },
        {
          hasMore: true,
          cursorPageKey: secondParticipant,
          cursorRowKey: secondParticipant,
          conflict: false,
        },
        {
          hasMore: false,
          cursorPageKey: secondParticipant,
          cursorRowKey: secondParticipant,
          conflict: false,
        },
      ])

      await expect(
        runTopicMergePriorityTestPage({
          operationId: seeded.operationId,
          participantIds: participants,
          position: 0,
          cursorPageKey: firstParticipant!,
          cursorRowKey: null,
          limit: 2,
        }),
      ).rejects.toThrow(RangeError)
      await expect(
        runTopicMergePriorityTestPage({
          operationId: seeded.operationId,
          participantIds: participants,
          position: 0,
          cursorPageKey: null,
          cursorRowKey: objA!,
          limit: 2,
        }),
      ).rejects.toThrow(RangeError)
      await expect(
        runTopicMergePriorityTestPage({
          operationId: seeded.operationId,
          participantIds: participants,
          position: 17,
          cursorPageKey: firstParticipant!,
          cursorRowKey: null,
          limit: 1,
        }),
      ).rejects.toThrow(RangeError)
    } finally {
      await seeded.cleanup()
    }
  })
})
