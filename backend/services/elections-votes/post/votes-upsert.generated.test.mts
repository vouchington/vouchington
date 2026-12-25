import { expect, it, beforeAll, describe } from 'vitest'
import { createTestUser, insertTestPost } from '@voucha/test-helpers'
import { onceElectionVoteStatsCompleted } from '@voucha/test-helpers/election-vote-stats'
import { getPostElectionById } from './get-election.mts'
import { upsertPostElectionVotes } from './votes-upsert.mts'
import type { PrivateUser } from '@services/users/types'

describe('votes-upsert.generated', () => {
  let user: PrivateUser

  beforeAll(async () => {
    user = await createTestUser()
  })

  it('full vote flow updates stats and refreshes cached election view', async () => {
    const postId = await insertTestPost({
      title: 'Post election full vote flow',
      slug: `post-election-vote-flow-${Math.random().toString(36).slice(2, 10)}`,
      createdById: user.id,
      markdown: 'Post election full vote flow markdown',
    })

    const before = await getPostElectionById(postId)
    expect(before).toMatchObject({
      __entity_type: 'post_election',
      id: postId,
      votes_score_net: 0,
      votes_count_up: 0,
      votes_count_down: 0,
    })

    await upsertPostElectionVotes(user.id, [{ entityId: postId, score: 1 }])

    await onceElectionVoteStatsCompleted({ electionId: postId, orderingKey: 'post' })

    const refreshed = await getPostElectionById(postId)
    expect(refreshed).toBeTruthy()
    expect(refreshed?.votes_count_up).toBe(1)
    expect(refreshed?.votes_count_down).toBe(0)
    expect(refreshed?.votes_score_net).toBe(1)
  })

  it('writes nothing when the vote is the same as before', async () => {
    const postId = await insertTestPost({
      title: 'Post election repeated vote',
      slug: `post-election-repeated-vote-${Math.random().toString(36).slice(2, 10)}`,
      createdById: user.id,
      markdown: 'Post election repeated vote markdown',
    })
    const vote = () => upsertPostElectionVotes(user.id, [{ entityId: postId, score: 1 }])

    await expect(vote()).resolves.toMatchObject([{ entity_id: postId, score: 1 }])
    await expect(vote()).resolves.toEqual([])
  })

  it('does not append a Clear for a user who has never voted', async () => {
    const postId = await insertTestPost({
      title: 'Post election first Clear',
      slug: `post-election-first-clear-${Math.random().toString(36).slice(2, 10)}`,
      createdById: user.id,
      markdown: 'Post election first Clear markdown',
    })

    await expect(
      upsertPostElectionVotes(user.id, [{ entityId: postId, score: null }]),
    ).resolves.toEqual([])
  })
})
