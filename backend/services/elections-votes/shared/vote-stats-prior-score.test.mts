import { describe, expect, it } from 'vitest'
import { beginTransaction, createTestTopic } from '@voucha/test-helpers'
import {
  getTopicVotesScoreNet,
  getTransactionBackendPid,
  waitForBackendOnLock,
} from '@voucha/test-helpers/entities/vote-stats-prior-score'
import { TOPIC_ELECTION_CONFIG } from '../topic/config.mts'
import { buildElectionStatsUpdateQuery } from './vote-stats-update-query.mts'

function statsForNetScore(score: number, xmax: string) {
  return {
    votes_score_up: Math.max(score, 0),
    votes_score_none: 0,
    votes_score_down: Math.max(-score, 0),
    votes_count_up: score > 0 ? 1 : 0,
    votes_count_none: 0,
    votes_count_down: score < 0 ? 1 : 0,
    snapshot: { xmax, xipCount: 0 },
  }
}

describe('vote stats prior score', () => {
  it('returns the committed values of a concurrent writer as the prior score', async () => {
    const topic = await createTestTopic({
      hostname: `vote-prior-${crypto.randomUUID()}.example.com`,
    })
    await using first = await beginTransaction()
    await using second = await beginTransaction()
    const secondPid = await getTransactionBackendPid(second)
    const firstWrite = await first<{ prior_votes_score_net: number }>(
      buildElectionStatsUpdateQuery(TOPIC_ELECTION_CONFIG, topic.id, statsForNetScore(1, '1')),
    )
    expect(firstWrite.rows[0]?.prior_votes_score_net).toBe(0)

    const secondWrite = second<{ prior_votes_score_net: number }>(
      buildElectionStatsUpdateQuery(TOPIC_ELECTION_CONFIG, topic.id, statsForNetScore(-1, '2')),
    )
    // Wait until the second writer is queued behind the first writer's uncommitted row version.
    try {
      await waitForBackendOnLock(first, secondPid)
    } catch (err) {
      // Release the row so the queued write finishes before the scope disposes `second`.
      await first.rollback()
      await secondWrite.catch(() => undefined)
      throw err
    }
    await first.commit()

    expect((await secondWrite).rows[0]?.prior_votes_score_net).toBe(1)
    expect(await getTopicVotesScoreNet(second, topic.id)).toBe(-1)
    await second.commit()
  })
})
