import { randomBytes } from 'node:crypto'
import { ReplicaBehindError } from '@modules/queue-errors/replica-row-missing'
import {
  createTestUserDirect,
  getPersistedPostVoteStats,
  insertPostElectionVote,
  insertTestPost,
} from '@voucha/test-helpers'
import { answerPostgresReadsForTest } from '@voucha/test-helpers/injected-failures'
import { observeTestPostgresQueryPools } from '@voucha/test-helpers/postgres-query-pool-observer'
import { mintUuidv7 } from '@modules/utils/ids'
import { describe, expect, it, onTestFinished } from 'vitest'
import { POST_ELECTION_CONFIG } from '../post/config.mts'
import { updatePostElectionVoteStats } from '../post/vote-stats.mts'
import { aggregateElectionVoteStatsFromReplica } from './vote-aggregation.mts'

const COUNT_QUERY = '/* aggregateElectionVoteStats */'

describe('recounting votes on a lagging replica', () => {
  it('fails while the last vote is missing, then counts it without another vote', async () => {
    const { postId, voterIds } = await createPostAndVoters(2)
    await insertPostElectionVote(voterIds[0]!, postId, 1, mintUuidv7())
    const withoutLastVote = await readReplicaRow(postId, 1)
    await insertPostElectionVote(voterIds[1]!, postId, 1, mintUuidv7())
    onTestFinished(answerPostgresReadsForTest(COUNT_QUERY, [[withoutLastVote]]))

    await expect(recount(postId)).rejects.toBeInstanceOf(ReplicaBehindError)
    await recount(postId)

    await expect(getPersistedPostVoteStats(postId)).resolves.toMatchObject({ votes_count_up: 2 })
  })

  it('fails while a vote that committed after a newer one is missing, then counts it', async () => {
    const { postId, voterIds } = await createPostAndVoters(2)
    const [lowerId, higherId] = [mintUuidv7(), mintUuidv7()].toSorted()
    await insertPostElectionVote(voterIds[0]!, postId, 1, higherId!)
    const withoutLowerId = await readReplicaRow(postId, 1)
    await insertPostElectionVote(voterIds[1]!, postId, 1, lowerId!)
    onTestFinished(answerPostgresReadsForTest(COUNT_QUERY, [[withoutLowerId]]))

    await expect(recount(postId)).rejects.toBeInstanceOf(ReplicaBehindError)
    await recount(postId)

    await expect(getPersistedPostVoteStats(postId)).resolves.toMatchObject({ votes_count_up: 2 })
  })

  it('leaves a vote cast after its window to the recount of that vote', async () => {
    const { postId, voterIds } = await createPostAndVoters(1)
    const withoutVotes = await readReplicaRow(postId, 0)
    await insertPostElectionVote(voterIds[0]!, postId, 1, mintUuidv7())
    onTestFinished(answerPostgresReadsForTest(COUNT_QUERY, [[withoutVotes]]))

    await expect(
      updatePostElectionVoteStats(postId, new Date(Date.now() - 60_000)),
    ).resolves.toBeUndefined()
  })

  it('looks up recent votes on the primary and counts on the replica', async () => {
    const { postId } = await createPostAndVoters(0)
    const count = () => aggregateElectionVoteStatsFromReplica(POST_ELECTION_CONFIG, postId)

    const recent = await observeTestPostgresQueryPools('getRecentVoteIdsFromPrimary', count)
    const counted = await observeTestPostgresQueryPools('aggregateElectionVoteStats', count)

    expect(recent.pools).toEqual(['write'])
    expect(counted.pools).toEqual(['read'])
  })
})

/** Recounts with a window that closes after every vote the test cast. */
function recount(postId: string): Promise<void> {
  return updatePostElectionVoteStats(postId, new Date(Date.now() + 1_000))
}

/** The recount's row as a replica returns it now, to replay after newer votes exist. */
async function readReplicaRow(
  postId: string,
  recentVotesFound: number,
): Promise<Record<string, unknown>> {
  const { snapshot, ...stats } = await aggregateElectionVoteStatsFromReplica(
    POST_ELECTION_CONFIG,
    postId,
  )
  return {
    ...stats,
    votes_snapshot_xmax: snapshot.xmax,
    votes_snapshot_xip_count: snapshot.xipCount,
    recent_votes_found: recentVotesFound,
  }
}

async function createPostAndVoters(count: number) {
  const suffix = randomBytes(6).toString('hex')
  const creator = await createTestUserDirect({ username: `test-lag-creator-${suffix}` })
  const voters = await Promise.all(
    Array.from({ length: count }, (_, index) =>
      createTestUserDirect({ username: `test-lag-voter-${index}-${suffix}` }),
    ),
  )
  const postId = await insertTestPost({
    title: `Replica lag ${suffix}`,
    slug: `replica-lag-${suffix}`,
    createdById: creator.id,
    markdown: 'test',
  })
  return { postId, voterIds: voters.map(voter => voter.id) }
}
