import { readSubjectTopicRelationFacts } from '@voucha/test-helpers/data-stores/psql/classifier-runs/subject-topic-relations'
import { background } from '@queues/background/queues'
import { getEntityRelationElectionVote } from '@services/elections-votes/entity-relation/votes-get'
import { upsertEntityRelation } from '@services/entity-relations'
import { getEntityRelationMetadataOrThrow } from '@services/entity-relations/metadata'
import { createTestUser, readAllQueueJobs } from '@voucha/test-helpers'
import { getTestPrivateUserById } from '@voucha/test-helpers/entities/users'
import { getClassifierRunFacts } from '@voucha/test-helpers/data-stores/psql/classifier-runs/run-facts'
import {
  createPostClassifierExecutionFixture,
  initializePostClassifierExecutionTests,
  type PostClassifierExecutionFixture,
} from '@voucha/test-helpers/data-stores/psql/post-classifier/execution'
import { remoteDecisionFor } from '@voucha/test-helpers/data-stores/psql/post-classifier/outcomes'
import { setTestPostClearanceStatus } from '@voucha/test-helpers/entities/post-clearance'
import {
  getPostClearanceChanges,
  getPostClearanceStatus,
} from '@voucha/test-helpers/entities/post-clearance-reads'
import { POST_CLASSIFIER_SYSTEM_USERNAME } from '@voucha/types/entities/post-classifier'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { completeClassifierRun, persistClassifierRunOutcomes } from '@services/classifier-runs'

async function persist(setup: PostClassifierExecutionFixture, remotePositive: boolean) {
  expect(
    await persistClassifierRunOutcomes(setup.adapter, {
      lease: setup.lease,
      remoteDecision: remoteDecisionFor(setup, remotePositive),
    }),
  ).toBe('persisted')
}

const facts = async (setup: PostClassifierExecutionFixture) =>
  (await getClassifierRunFacts(setup.post.id, POST_CLASSIFIER_SYSTEM_USERNAME))[0]!

const topicIdFor = (setup: PostClassifierExecutionFixture) =>
  setup.lease.resolved.configuration.remote.questions[0]!.topicId

const relationTopicIds = async (postId: string) =>
  (await readSubjectTopicRelationFacts({ postId, rssFeedItemId: null }))
    .map(relation => relation.topicId)
    .toSorted()

function hasPostNotification(
  jobs: Awaited<ReturnType<typeof background.getJobs>>,
  postId: string,
): boolean {
  return jobs.some(
    job =>
      job.name === 'notifications.processReconcilePostNotifications' &&
      (job.data as { postId: string }).postId === postId,
  )
}

describe('post classifier effects on the shared lifecycle (real PG)', () => {
  let release: (() => Promise<void>) | undefined
  beforeAll(async () => {
    release = await initializePostClassifierExecutionTests()
  })
  afterAll(async () => release?.())

  it('applies single and multiple positive tags in the completion transaction', async () => {
    const remote = await createPostClassifierExecutionFixture()
    await persist(remote, true)
    expect(await completeClassifierRun(remote.adapter, remote.lease)).toEqual({
      kind: 'completed',
      effects: { addedTopicIds: [topicIdFor(remote)] },
    })

    const multiple = await createPostClassifierExecutionFixture(['marketplace'])
    await persist(multiple, true)
    const expected = multiple.lease.resolved.configuration.remote.questions
      .map(question => question.topicId)
      .toSorted()
    const result = await completeClassifierRun(multiple.adapter, multiple.lease)
    expect(result).toMatchObject({ kind: 'completed', effects: { addedTopicIds: expected } })
    expect(await relationTopicIds(multiple.post.id)).toEqual(expected)
    expect(await facts(multiple)).toMatchObject({
      completed_at: expect.any(Date),
      lease_token: null,
    })
  })

  it('completes a no-positive outcome without creating relations', async () => {
    const setup = await createPostClassifierExecutionFixture()
    await persist(setup, false)

    expect(await completeClassifierRun(setup.adapter, setup.lease)).toMatchObject({
      kind: 'completed',
      effects: { addedTopicIds: [] },
    })

    expect(
      await readSubjectTopicRelationFacts({ postId: setup.post.id, rssFeedItemId: null }),
    ).toEqual([])
    expect(await facts(setup)).toMatchObject({ completed_at: expect.any(Date) })
  })

  it('rolls relations, votes, the marker and the notification back when an effect fails', async () => {
    const setup = await createPostClassifierExecutionFixture(['self-promotion', 'marketplace'])
    await persist(setup, true)
    const failing = {
      ...setup.adapter,
      applyEffects: async (...args: Parameters<typeof setup.adapter.applyEffects>) => {
        await setup.adapter.applyEffects(...args)
        throw new Error('rollback effects')
      },
    }

    await expect(completeClassifierRun(failing, setup.lease)).rejects.toThrow('rollback effects')

    expect(
      await readSubjectTopicRelationFacts({ postId: setup.post.id, rssFeedItemId: null }),
    ).toEqual([])
    expect(await facts(setup)).toMatchObject({ completed_at: null })
    expect(hasPostNotification(await readAllQueueJobs(background), setup.post.id)).toBe(false)
    expect(await completeClassifierRun(setup.adapter, setup.lease)).toMatchObject({
      kind: 'completed',
    })
    expect(await relationTopicIds(setup.post.id)).toHaveLength(6)
  })

  it('replays without duplicating relations and attributes shared-actor tags correctly', async () => {
    const first = await createPostClassifierExecutionFixture()
    const second = await createPostClassifierExecutionFixture()
    await persist(first, true)
    await persist(second, true)
    const human = await createTestUser()
    const topicId = topicIdFor(first)
    await upsertEntityRelation(
      human,
      getEntityRelationMetadataOrThrow({
        subjectType: 'post',
        objectType: 'topic',
        predicate: 'category',
      }),
      first.post,
      [{ id: topicId }],
      { vote: true },
    )

    await completeClassifierRun(first.adapter, first.lease)
    await completeClassifierRun(second.adapter, second.lease)
    expect(await completeClassifierRun(first.adapter, first.lease)).toEqual({ kind: 'replay' })

    const firstRelations = await readSubjectTopicRelationFacts({
      postId: first.post.id,
      rssFeedItemId: null,
    })
    const secondRelations = await readSubjectTopicRelationFacts({
      postId: second.post.id,
      rssFeedItemId: null,
    })
    expect(firstRelations).toHaveLength(1)
    expect(secondRelations).toHaveLength(1)
    expect(firstRelations[0]?.createdById).toBe(human.id)
    expect(secondRelations[0]?.createdById).toBe(first.lease.resolved.actorId)
    const relationId = firstRelations[0]?.id
    if (!relationId) throw new Error('Expected tagged relation ID')
    await expect(getEntityRelationElectionVote(human.id, relationId)).resolves.toMatchObject({
      choice: 'confirm',
    })
    await expect(
      getEntityRelationElectionVote(first.lease.resolved.actorId, relationId),
    ).resolves.toMatchObject({ choice: 'confirm' })
    // The restriction on platform-account trust signals does not apply to this service-level
    // writer: the actor is the seeded @post-classifier ai_agent and its relation vote persists.
    await expect(getTestPrivateUserById(first.lease.resolved.actorId)).resolves.toMatchObject({
      account_type: 'ai_agent',
    })
  })

  it('completes without altering approval history, and replays after un-approval', async () => {
    const setup = await createPostClassifierExecutionFixture()
    await persist(setup, true)
    const history = await getPostClearanceChanges(setup.post.id)

    expect(await completeClassifierRun(setup.adapter, setup.lease)).toMatchObject({
      kind: 'completed',
    })

    await expect(getPostClearanceStatus(setup.post.id)).resolves.toBe('approved')
    await expect(getPostClearanceChanges(setup.post.id)).resolves.toEqual(history)
    await setTestPostClearanceStatus(setup.post.id, 'pending')
    expect(await completeClassifierRun(setup.adapter, setup.lease)).toEqual({ kind: 'replay' })
  })

  it('applies nothing once the post loses approval before completion', async () => {
    const setup = await createPostClassifierExecutionFixture()
    await persist(setup, true)
    await setTestPostClearanceStatus(setup.post.id, 'pending')

    expect(await completeClassifierRun(setup.adapter, setup.lease)).toEqual({ kind: 'stale' })

    expect(
      await readSubjectTopicRelationFacts({ postId: setup.post.id, rssFeedItemId: null }),
    ).toEqual([])
    expect(await facts(setup)).toMatchObject({ completed_at: null })
  })
})
