import { describe, expect, it } from 'vitest'
import { buildMonthlyPartitionName } from '@vouchington/postgres/partitions'
import { insertTestCommunity } from '@voucha/test-helpers/entities/communities'
import {
  insertTestCommunityReviewChange,
  insertTestPendingCommunityPostReview,
} from '@voucha/test-helpers/entities/community-post-reviews'
import { createTestPost } from '@voucha/test-helpers/entities/create-test-entities'
import { setTestPostClearanceStatus } from '@voucha/test-helpers/entities/post-clearance'
import { createTestUser } from '@voucha/test-helpers/entities/users'
import {
  readTestCommunityReviewChild,
  readTestPostClearanceChild,
} from '@voucha/test-helpers/partition-monthly-decision-history'
import { createCopyrightPartitionRetirementRecorder } from '@voucha/test-helpers/partition-retirement-failure'
import { read } from '@data-stores/psql'
import { listTestMonthlyDropCandidates } from '@voucha/test-helpers/monthly-partition-candidates'
import { listMonthlyDropCandidates } from './monthly-partition-candidates.mts'
import {
  createMonthlyPartitions,
  retireMonthlyDropCandidates,
  retireMonthlyPartitionCandidate,
} from './monthly-partitions.mts'

type PartitionDropOutcome = Awaited<ReturnType<typeof retireMonthlyPartitionCandidate>>

type Recorder = ReturnType<typeof createCopyrightPartitionRetirementRecorder>

async function sweepRecorded(
  recorder: Recorder,
  referenceDate: Date,
): Promise<PartitionDropOutcome[]> {
  const { candidates } = await listMonthlyDropCandidates(recorder.query)
  return retireMonthlyDropCandidates(candidates, referenceDate, 500, candidate =>
    retireMonthlyPartitionCandidate(candidate, referenceDate, 500, recorder.begin),
  )
}

describe('monthly decision history lifecycle', () => {
  it('routes bootstrap writes to both monthly children and can create later children', async () => {
    const author = await createTestUser()
    const community = await insertTestCommunity({ createdById: author.id })
    const post = await createTestPost({ user: author, community_id: community.id })
    await setTestPostClearanceStatus(post.id, 'approved')
    await insertTestPendingCommunityPostReview({ communityId: community.id, postId: post.id })
    await insertTestCommunityReviewChange({
      communityId: community.id,
      postId: post.id,
      changedById: author.id,
    })
    const current = new Date()
    const currentMonth = (table: string) =>
      buildMonthlyPartitionName(table, current.getUTCFullYear(), current.getUTCMonth() + 1)
    expect(await readTestPostClearanceChild(post.id)).toBe(currentMonth('post_clearance_changes'))
    expect(await readTestCommunityReviewChild(post.id)).toBe(
      currentMonth('community_post_review_changes'),
    )
    await expect(createMonthlyPartitions()).resolves.toBeUndefined()
  })

  it('routes both histories through guarded retirement only beyond 72 calendar months', async () => {
    const tables = ['post_clearance_changes', 'community_post_review_changes']
    const recorder = createCopyrightPartitionRetirementRecorder(tables, ['1995_03', '2003_05'])
    const outcomes = await sweepRecorded(recorder, new Date('2006-02-15T00:00:00.000Z'))
    for (const table of tables) {
      expect(outcomes).toContainEqual({
        table,
        partition: `${table}__p_1995_03`,
        outcome: 'dropped',
      })
      expect(outcomes).toContainEqual({
        table,
        partition: `${table}__p_2003_05`,
        outcome: 'refused',
        reason: 'inside-retention',
      })
    }
    expect(
      recorder.statements.filter(statement => statement.includes('retireMonthlyPartition:drop')),
    ).toHaveLength(tables.length)
    expect(
      recorder.statements.filter(statement => statement.includes('lockCandidate')),
    ).toHaveLength(tables.length)
    const lockOrder = recorder.statements.flatMap(
      statement =>
        /cleanupPartitions:(lockReference|lockParent|lockCandidate)/.exec(statement)?.slice(1) ??
        [],
    )
    expect(lockOrder).toEqual(
      tables.flatMap(() => ['lockReference', 'lockParent', 'lockCandidate']),
    )
    expect(
      recorder.statements.filter(
        statement =>
          /lock(Reference|Parent|Candidate) \*\//.test(statement) && !statement.endsWith(' NOWAIT'),
      ),
    ).toEqual([])
  })
})

describe('copyright history partitions', () => {
  it('creates only DEFAULT children for copyright history and excludes them from monthly retirement', async () => {
    const tables = [
      'copyright_notice_email_correspondence_reviews',
      'copyright_notice_email_intake_reviews',
      'copyright_notice_lifecycle_changes',
      'copyright_notice_submission_assessments',
      'copyright_repeat_infringer_dispositions',
      'copyright_repeat_infringer_reviews',
      'copyright_restriction_administrator_lifts',
      'copyright_territorial_decisions',
      'copyright_territorial_redress_decisions',
    ]
    const { rows } = await read<{ name: string; bounds: string }>(
      `/* copyrightDefaultHistoryPartitions */
        SELECT parent.relname AS name, pg_get_expr(child.relpartbound, child.oid) AS bounds
        FROM pg_inherits inheritance
        JOIN pg_class parent ON parent.oid = inheritance.inhparent
        JOIN pg_class child ON child.oid = inheritance.inhrelid
        WHERE parent.relname = ANY($1::text[])
        ORDER BY parent.relname, child.relname`,
      [tables],
    )
    expect(rows).toEqual(tables.map(name => ({ name, bounds: 'DEFAULT' })))
    const candidates = await listTestMonthlyDropCandidates()
    expect(candidates.filter(candidate => tables.includes(candidate.table))).toEqual([])
  })
})
