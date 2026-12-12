import { describe, expect, it } from 'vitest'
import type { runDataRetentionCleanup } from '@services/data-retention'
import { getTestPostVoteIds, hasTestUserAgentString } from '@voucha/test-helpers'
import {
  createTestDailyVoteRetentionPage,
  createTestVoteRetentionUserAgent,
  createTestVoteRetentionPostBallots,
  spyOnTestVoteRetentionAdmission,
} from '@voucha/test-helpers/vote-retention-processor-fixtures'
import processPsql from '../processors.mts'

type DailyRetentionResult = Awaited<ReturnType<typeof runDataRetentionCleanup>>

describe('processPsql daily vote retention admission', () => {
  it('enqueues a continuation when ballots have another page', async () => {
    const addBulk = await spyOnTestVoteRetentionAdmission(
      'vote-retention__ac7f915d41e67703d3f30d0ff6554441',
    )

    const fixture = await createTestDailyVoteRetentionPage('ballots')
    const { owned, neighbor } = fixture.ballot!
    const result = (await processPsql(
      'dataRetentionCleanup',
      undefined,
      undefined,
      'parent-retention-job',
      { retention: fixture.retention },
    )) as DailyRetentionResult
    expect(result.supersededVoteBallots.find(page => page.voteTable === 'post_votes')).toEqual({
      voteTable: 'post_votes',
      scanned: 2,
      deleted: 1,
      hasMore: true,
    })
    expect(await getTestPostVoteIds(owned.postId, owned.userId)).toEqual([
      owned.secondOlderId,
      owned.postSupersederId,
    ])
    expect(await getTestPostVoteIds(neighbor.postId, neighbor.userId)).toEqual([
      neighbor.postOlderId,
      neighbor.postSupersederId,
    ])
    expect(addBulk).toHaveBeenCalledOnce()
    const rows = addBulk.mock.calls[0]![0]
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({
      name: 'continueVoteRetentionCleanup',
      opts: { jobId: 'vote-retention__ac7f915d41e67703d3f30d0ff6554441' },
    })
    expect(rows[0]!.data).toEqual({
      voteTables: ['post_votes'],
      userAgentStrings: false,
    })
  })

  it('enqueues a continuation when user agents have another page', async () => {
    const addBulk = await spyOnTestVoteRetentionAdmission(
      'vote-retention__a3db23baf0d28d1e43e0981b9fbbd323',
    )

    const fixture = await createTestDailyVoteRetentionPage('user agents')
    const result = (await processPsql(
      'dataRetentionCleanup',
      undefined,
      undefined,
      'parent-retention-job',
      { retention: fixture.retention },
    )) as DailyRetentionResult
    expect(result.orphanedUserAgentStrings).toEqual({ scanned: 1, deleted: 1, hasMore: true })
    expect(await hasTestUserAgentString(fixture.userAgents!.neighbor)).toBe(true)
    expect(addBulk).toHaveBeenCalledOnce()
    const rows = addBulk.mock.calls[0]![0]
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({
      name: 'continueVoteRetentionCleanup',
      opts: { jobId: 'vote-retention__a3db23baf0d28d1e43e0981b9fbbd323' },
    })
    expect(rows[0]!.data).toEqual({
      voteTables: [],
      userAgentStrings: true,
    })
  })

  it('does not enqueue a continuation when all retention pages are complete', async () => {
    const addBulk = await spyOnTestVoteRetentionAdmission()
    const ballot = await createTestVoteRetentionPostBallots()
    const owned = await createTestVoteRetentionUserAgent()
    const neighborBallot = await createTestVoteRetentionPostBallots()
    const neighbor = await createTestVoteRetentionUserAgent()

    const result = (await processPsql(
      'dataRetentionCleanup',
      undefined,
      undefined,
      'parent-retention-job',
      {
        retention: {
          families: ['supersededVoteBallots', 'orphanedUserAgentStrings'],
          voteRetention: { batchSize: 2, now: new Date('2100-01-01T00:00:00Z') },
          voteBallotIdsByTable: { post_votes: [ballot.postSupersederId] },
          userAgentStringIds: [owned.userAgentStringId],
        },
      },
    )) as DailyRetentionResult
    expect(result.supersededVoteBallots.find(page => page.voteTable === 'post_votes')).toEqual({
      voteTable: 'post_votes',
      scanned: 2,
      deleted: 1,
      hasMore: false,
    })
    expect(result.orphanedUserAgentStrings).toEqual({ scanned: 1, deleted: 1, hasMore: false })
    expect(await getTestPostVoteIds(neighborBallot.postId, neighborBallot.userId)).toEqual([
      neighborBallot.postOlderId,
      neighborBallot.postSupersederId,
    ])
    expect(await hasTestUserAgentString(neighbor.userAgentStringId)).toBe(true)
    expect(addBulk).not.toHaveBeenCalled()
  })
})
