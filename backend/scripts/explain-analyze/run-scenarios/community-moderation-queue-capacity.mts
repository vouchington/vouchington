import assert from 'node:assert/strict'
import { beginTransaction, write } from '@data-stores/psql'
import { searchCommunityModerationQueue } from '@services/communities/publications/moderation-queue'
import { encodeCommunityModerationQueueCursor } from '@services/communities/publications/moderation-queue-cursor'
import { registerScenarioContract, type PlanExpectation } from '../plan-expectations.mts'
import { SEEDED_ROWS_BY_RELATION } from '../plan-seeded-rows.mts'
import { runAndCapture } from '../run-support.mts'
import { seedCommunityModerationQueue } from './community-moderation-queue-fixture.mts'

const limit = 100
const queryName = 'searchCommunityModerationQueue'

// Page selection and distinct-reporter enrichment together, in both forced modes.
const reportVisits = {
  merged: { first: 1_333, continuation: 1_277 },
  report: { first: 1_333, continuation: 1_221 },
}

function queueCursor(row: { id: string; created_at: Date }): string {
  return encodeCommunityModerationQueueCursor({
    id: row.id,
    // The fixture timestamps originate in UUIDv7 IDs. The route encodes six fractional digits.
    cursor_created_at: row.created_at.toISOString().replace(/Z$/, '000Z'),
  })
}

export async function runCommunityModerationQueueCapacityScenarios(): Promise<void> {
  try {
    await using transaction = await beginTransaction()
    const fixture = await seedCommunityModerationQueue(transaction)
    await transaction(`/* analyzeCommunityModerationQueue */
      ANALYZE posts, community_post_reviews, moderation_reports`)
    for (const source of [undefined, 'report'] as const) {
      const mode = source ?? 'merged'
      const expected = source ? fixture.queue.filter(row => row.source === source) : fixture.queue
      for (const [index, page] of (['first', 'continuation'] as const).entries()) {
        const scenario = `community-moderation-queue-${mode}-${page}`
        const expectations: PlanExpectation[] = [
          {
            kind: 'maxProcessedRows',
            relation: 'moderation_reports',
            max: reportVisits[mode][page],
          },
          { kind: 'maxProcessedRows', relation: 'moderation_report_judgements', max: 0 },
          {
            kind: 'maxProcessedRows',
            relation: 'community_post_reviews',
            // This fixture contains pending reviews and approval lookups, with no automod flags.
            // Merge Append may stop the review stream early; a full stream still visits at most a page.
            max: source ? limit + 1 : 2 * (limit + 1),
          },
        ]
        if (!source) {
          expectations.push({
            kind: 'usesIndexes',
            indexes: ['idx_comm_post_reviews__queue_pending'],
          })
        }
        registerScenarioContract(scenario, {
          expectations,
          seededRows: {
            posts: SEEDED_ROWS_BY_RELATION.posts! + fixture.seededRows.posts,
            moderation_reports:
              SEEDED_ROWS_BY_RELATION.moderation_reports! + fixture.seededRows.moderation_reports,
          },
          crossPartition: {
            posts: 'Moderation reports and reviews can target posts across creation months.',
          },
        })
        const expectedPage = expected.slice(index * limit, (index + 1) * limit)
        assert.equal(expectedPage.length, limit)
        const after = index === 0 ? undefined : queueCursor(expected[index * limit - 1]!)
        const expectedEnd = queueCursor(expectedPage.at(-1)!)
        await runAndCapture(
          scenario,
          async () => {
            const result = await searchCommunityModerationQueue(fixture.communityId, {
              limit,
              source,
              after,
              query: transaction,
            })
            assert.deepEqual(
              result.entries.map(row => ({ id: row.id, source: row.queue_source })),
              expectedPage.map(({ id, source: queueSource }) => ({ id, source: queueSource })),
            )
            assert.equal(result.hasNextPage, true)
            assert.equal(encodeCommunityModerationQueueCursor(result.entries.at(-1)!), expectedEnd)
          },
          undefined,
          queryName,
          { transaction },
        )
      }
    }
  } finally {
    // Rollback restores statistics rows, but ANALYZE updates relation tuple counts in place.
    await write(`/* analyzeCommunityModerationQueueRestoreStats */
      ANALYZE posts, community_post_reviews, moderation_reports`)
  }
}
