import { randomUUID } from 'node:crypto'
import type { Job } from 'glide-mq'
import { createTestUserDirect, insertTestPost, insertTestPostVote } from '@voucha/test-helpers'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { answerPostgresReadsForTest } from '@voucha/test-helpers/injected-failures'
import { replicaReadJobsConfig } from '@data-stores/valkey-glide-mq/replica-read-jobs'
import { describe, expect, it, onTestFinished } from 'vitest'
import type {
  ElectionJobData,
  ElectionLane,
} from '@queues/background/enqueues/vote-aggregation-jobs'
import { processElection } from './elections.mts'

/** Every production lane, so a new ElectionLane fails this file at typecheck. */
function electionLanes(): ElectionLane[] {
  const lanes = {
    topic: true,
    hostname: true,
    agent_moderation: true,
    post: true,
    entity_relation: true,
    rss_feed_item: true,
    user_vouch: true,
  } as const satisfies Record<ElectionLane, true>
  return Object.keys(lanes) as ElectionLane[]
}

function electionJob(lane: ElectionLane): Job<ElectionJobData> {
  const data =
    lane === 'entity_relation'
      ? {
          electionId: randomUUID(),
          orderingKey: lane,
          relationTable: 'relation__post__category__topic',
        }
      : { electionId: randomUUID(), orderingKey: lane }
  return { data, opts: {}, timestamp: Date.now() } as Job<ElectionJobData>
}

describe('processElection', () => {
  it.each(electionLanes())('recomputes an election of the %s lane', async lane => {
    await expect(processElection(electionJob(lane))).resolves.toBeUndefined()
  })

  it('requires the votes of its own window, even when the replica delay was raised since', async () => {
    await replicaReadJobsConfig.waitForInitialization()
    onTestFinished(overrideDynamicConfigFieldsForTest(replicaReadJobsConfig, { delay_ms: 300_000 }))
    const author = await createTestUserDirect({
      username: `test-window-${randomUUID().slice(0, 8)}`,
    })
    const postId = await insertTestPost({
      title: 'Recount window',
      slug: `recount-window-${randomUUID()}`,
      createdById: author.id,
      markdown: 'test',
    })
    await insertTestPostVote(postId, author.id, '1.2.3.4', 1)
    const replicaWithoutVotes = { recent_votes_found: 0 }
    onTestFinished(
      answerPostgresReadsForTest('/* aggregateElectionVoteStats */', [[replicaWithoutVotes]]),
    )
    const job = {
      data: { electionId: postId, orderingKey: 'post' },
      opts: {},
      timestamp: Date.now(),
    } as Job<ElectionJobData>

    await expect(processElection(job)).rejects.toMatchObject({ name: 'ReplicaBehindError' })
  })
})
