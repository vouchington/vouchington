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
import { replicaReadJobOptions } from '@data-stores/valkey-glide-mq/replica-read-jobs'
import { getMinUuidv7ForDate, mintUuidv7 } from '@modules/utils/ids'
import { describe, expect, it, onTestFinished } from 'vitest'
import { POST_ELECTION_CONFIG } from '../post/config.mts'
import { updatePostElectionVoteStats } from '../post/vote-stats.mts'
import { aggregateElectionVoteStatsFromReplica } from './vote-aggregation.mts'

describe('recounting votes on a lagging replica', () => {
  it('fails while the last vote is missing, then counts it without another vote', async () => {
    const { postId, voterIds } = await createPostAndVoters(2)
    const firstVoteId = settledVoteId(2_000)
    await insertPostElectionVote(voterIds[0]!, postId, 1, firstVoteId)
    const withoutLastVote = await readReplicaRow(postId, firstVoteId)
    await insertPostElectionVote(voterIds[1]!, postId, 1, settledVoteId(1_000))
    onTestFinished(
      answerPostgresReadsForTest('/* aggregateElectionVoteStats */', [[withoutLastVote]]),
    )

    await expect(updatePostElectionVoteStats(postId)).rejects.toBeInstanceOf(ReplicaBehindError)
    await updatePostElectionVoteStats(postId)

    await expect(getPersistedPostVoteStats(postId)).resolves.toMatchObject({ votes_count_up: 2 })
  })

  it('fails while the replica has none of the votes', async () => {
    const { postId, voterIds } = await createPostAndVoters(1)
    const withoutVotes = await readReplicaRow(postId, null)
    await insertPostElectionVote(voterIds[0]!, postId, 1, settledVoteId(1_000))
    onTestFinished(answerPostgresReadsForTest('/* aggregateElectionVoteStats */', [[withoutVotes]]))

    await expect(updatePostElectionVoteStats(postId)).rejects.toBeInstanceOf(ReplicaBehindError)
  })

  it('leaves a vote younger than the replica delay to its own recount', async () => {
    const { postId, voterIds } = await createPostAndVoters(1)
    const withoutVotes = await readReplicaRow(postId, null)
    await insertPostElectionVote(voterIds[0]!, postId, 1, mintUuidv7())
    onTestFinished(answerPostgresReadsForTest('/* aggregateElectionVoteStats */', [[withoutVotes]]))

    await expect(updatePostElectionVoteStats(postId)).resolves.toBeUndefined()
  })

  it('looks up the latest vote on the primary and counts on the replica', async () => {
    const { postId } = await createPostAndVoters(0)
    const recount = () => aggregateElectionVoteStatsFromReplica(POST_ELECTION_CONFIG, postId)

    const latest = await observeTestPostgresQueryPools('getLatestSettledVoteIdFromPrimary', recount)
    const count = await observeTestPostgresQueryPools('aggregateElectionVoteStats', recount)

    expect(latest.pools).toEqual(['write'])
    expect(count.pools).toEqual(['read'])
  })
})

/** A vote cast long enough ago that the recount must include it. */
function settledVoteId(msBeforeDelay: number): string {
  return getMinUuidv7ForDate(new Date(Date.now() - replicaReadJobOptions().delay - msBeforeDelay))
}

/** The recount's row as a replica returns it now, to replay after newer votes exist. */
async function readReplicaRow(
  postId: string,
  latestVoteId: string | null,
): Promise<Record<string, unknown>> {
  const { snapshot, ...stats } = await aggregateElectionVoteStatsFromReplica(
    POST_ELECTION_CONFIG,
    postId,
  )
  return {
    ...stats,
    votes_snapshot_xmax: snapshot.xmax,
    votes_snapshot_xip_count: snapshot.xipCount,
    latest_vote_id: latestVoteId,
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
