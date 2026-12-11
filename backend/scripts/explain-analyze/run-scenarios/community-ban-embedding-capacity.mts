import assert from 'node:assert/strict'
import type { TransactionQuery } from '@data-stores/psql'
import { readBanPostHistoryPage } from '@services/communities/ban-evasion/history-page'
import { getBanHistoryScanBudget } from '@services/communities/ban-evasion/history'
import { registerScenarioContract } from '../plan-expectations.mts'
import { runAndCapture } from '../run-support.mts'

const QUERY = 'readBanPostHistoryPage'

export async function runCommunityBanHistoryCapacity(
  transaction: TransactionQuery,
  fixture: {
    communityId: string
    candidateId: string
    bannedId: string
    matchingPostId: string
    stalePostId: string
  },
  signal: 'hash' | 'embedding',
): Promise<void> {
  const { communityId, candidateId, bannedId, matchingPostId, stalePostId } = fixture
  const limit = getBanHistoryScanBudget() - 2
  const crossPartition = { posts: 'Posts can predate the ban and later community attachment.' }
  const trigger = `community-ban-${signal}-triggering-post`
  const history = `community-ban-${signal}-candidate-history`
  registerScenarioContract(trigger, {
    expectations: [
      { kind: 'maxProcessedRows', relation: 'posts', max: 2 },
      { kind: 'maxProcessedRows', relation: 'community_bans', max: 1 },
    ],
    crossPartition,
  })
  const read = (postId?: string) =>
    readBanPostHistoryPage(communityId, candidateId, postId, limit, undefined, {
      query: transaction,
    })
  await runAndCapture(
    trigger,
    async () => {
      const match = await read(matchingPostId)
      const miss = await read(stalePostId)
      assert.equal(match.source_user_id, bannedId)
      assert.equal(match.candidate_count, 1)
      assert.equal(miss.candidate_count, 1)
      if (signal === 'hash') {
        assert.equal(match.hash_candidate_id, matchingPostId)
        assert.equal(miss.hash_candidate_id, null)
      } else {
        assert.equal(match.similarity, 1)
        assert.equal(miss.similarity, 0)
      }
    },
    undefined,
    QUERY,
    { transaction, exactCapturedNames: [QUERY, QUERY], useWallClock: true },
  )

  registerScenarioContract(history, {
    expectations: [
      { kind: 'maxProcessedRows', relation: 'posts', max: limit + 1 },
      { kind: 'maxProcessedRows', relation: 'community_bans', max: 1 },
    ],
    crossPartition,
  })
  await runAndCapture(
    history,
    async () => {
      const page = await read()
      assert.equal(page.source_user_id, bannedId)
      assert.equal(page.candidate_count, limit)
      if (signal === 'hash') assert.equal(page.hash_candidate_id, matchingPostId)
      else assert.equal(page.similarity, 1)
    },
    undefined,
    QUERY,
    { transaction, exactCapturedNames: [QUERY], useWallClock: true },
  )
}
