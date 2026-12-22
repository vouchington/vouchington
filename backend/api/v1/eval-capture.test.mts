import { describe, expect, it, onTestFinished } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import {
  createTestUser,
  insertTestStory,
  setTestItemStoryId,
  insertTestCommunity,
  insertTestCommunityMember,
} from '@voucha/test-helpers'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { evalConfig } from '@services/evals/config'
import { createTestRssFeed } from '@voucha/test-helpers/rss-feed-create'
import {
  createStoryClusteringItem,
  makeStoryClusteringVectors,
} from '@voucha/test-helpers/data-stores/psql/classifier-runs/story-clustering-fixture'
import {
  createAutotaggerPostFixture,
  createNearbyTopic,
} from '@voucha/test-helpers/data-stores/psql/classifier-runs/autotagger-fixture'
import { removeEvalSet } from '@voucha/test-helpers/data-stores/psql/eval-runs'
import { moderatorEvalsConfig } from '@services/evals/moderator-evals-config'
import { randomUUID } from 'node:crypto'

const root = '/api/v1/evals'
const base = { priority: 'medium', required: true, candidates: [] }

async function setup(graderKind: string, classifier: string) {
  await evalConfig.waitForInitialization()
  onTestFinished(overrideDynamicConfigFieldsForTest(evalConfig, { global_enabled: true }))
  const request = createRequest()
  await request.authenticateAs(await createTestUser({ administrator: true }))
  const {
    body: { id },
  } = await request.post(root).send({ graderKind }).expect(200)
  onTestFinished(async () => {
    await removeEvalSet(id)
  })
  const listed = await request.get(root).query({ setId: id }).expect(200)
  expect(listed.body.results).toMatchObject([
    { id, grader_kind: graderKind, classifier, prompt_id: expect.any(String) },
  ])
  const path = `${root}/${id}/cases`
  return { request, path }
}

describe('administrator eval capture', () => {
  it('freezes a clustering representative and defaults to the current story', async () => {
    const { request, path } = await setup('story_choice', 'story-clustering-classifier')
    const { unit, at } = makeStoryClusteringVectors()
    const { id: feedId } = await createTestRssFeed({})
    const story = await insertTestStory()
    const other = await createStoryClusteringItem({
      feedId,
      embedding: at(0.9),
      title: 'Related article',
    })
    const incoming = await createStoryClusteringItem({
      feedId,
      embedding: unit,
      title: 'Incoming article',
    })
    await setTestItemStoryId(other.itemId, story.id)
    await setTestItemStoryId(incoming.itemId, story.id)
    await request
      .post(path)
      .send({ ...base, source: { kind: 'rss', id: incoming.itemId.toUpperCase() } })
      .expect(200)
    const result = await request.get(path).expect(200)
    expect(result.body.results).toMatchObject([
      {
        expected_labels: [`story:${story.id}`],
        candidate_snapshot: expect.arrayContaining([
          expect.objectContaining({ title: 'Related article', key: `story:${story.id}` }),
        ]),
      },
    ])
  })

  it('freezes the articles of a story without answer labels', async () => {
    const { request, path } = await setup('story_post', 'story-post')
    const { id: feedId } = await createTestRssFeed({})
    const story = await insertTestStory()
    const item = await createStoryClusteringItem({
      feedId,
      embedding: makeStoryClusteringVectors().unit,
      title: 'Source article',
    })
    await setTestItemStoryId(item.itemId, story.id)
    await request
      .post(path)
      .send({ ...base, source: { kind: 'story', id: story.id.toUpperCase() }, expectedLabels: [] })
      .expect(200)
    const result = await request.get(path).expect(200)
    expect(result.body.results).toMatchObject([
      { expected_labels: [], candidate_snapshot: [{ title: 'Source article' }] },
    ])
  })

  it('captures nearby topics for a live post', async () => {
    const { request, path } = await setup('topics', 'autotagger-agent')
    const { post, embedding } = await createAutotaggerPostFixture({ topicCount: 0 })
    const topic = await createNearbyTopic(embedding, 0.001)
    await request
      .post(path)
      .send({ ...base, source: { kind: 'post', id: post.id }, expectedLabels: [topic.id] })
      .expect(200)
    const result = await request.get(path).expect(200)
    expect(result.body.results[0].candidate_snapshot).toContainEqual(
      expect.objectContaining({ key: topic.id }),
    )
  })

  it('refuses a story source on an existing moderator classifier set', async () => {
    onTestFinished(overrideDynamicConfigFieldsForTest(moderatorEvalsConfig, { enabled: true }))
    const moderator = await createTestUser()
    const { id: communityId } = await insertTestCommunity({ createdById: moderator.id })
    await insertTestCommunityMember({ communityId, userId: moderator.id, role: 'moderator' })
    const request = createRequest()
    await request.authenticateAs(moderator)
    const {
      body: { id },
    } = await request
      .post(root)
      .send({ classifier: 'community-moderation', communityId })
      .expect(200)
    onTestFinished(async () => {
      await removeEvalSet(id)
    })
    await request
      .post(`${root}/${id}/cases`)
      .send({ ...base, source: { kind: 'story', id: randomUUID() }, expectedLabels: [] })
      .expect(400)
  })

  it('denies non-administrators before capture and rejects community story sets', async () => {
    const { request, path } = await setup('story_post', 'story-post')
    const plain = createRequest()
    await plain.authenticateAs(await createTestUser())
    await plain.post(root).send({ graderKind: 'story_post' }).expect(403)
    await plain
      .post(path)
      .send({ ...base, source: { kind: 'story', id: randomUUID() }, expectedLabels: [] })
      .expect(404)
    await request
      .post(root)
      .send({ graderKind: 'story_post', communityId: randomUUID() })
      .expect(422)
  })
})
