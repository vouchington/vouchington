import { randomUUID } from 'node:crypto'
import { buildStoryClusteringBindings } from '@agents/story-clustering/bindings'
import type { StructuredDecisionFetch } from '@modules/structured-decisions'
import { createEvalSet } from '@services/evals/sets'
import { getEvalCaseForRun } from '@services/evals/case-reads'
import { evalConfig } from '@services/evals/config'
import { createRssFeedItemEmbeddingContent } from '@services/rss-feed-items/content'
import { getRssFeedItemById } from '@services/rss-feed-items/get'
import {
  createTestUrlWithHostname,
  insertTestRssFeedItem,
  insertTestStory,
  setTestItemStoryId,
} from '@voucha/test-helpers'
import { createClassifierFixture } from '@voucha/test-helpers/data-stores/psql/classifiers'
import {
  createStoryClusteringItem,
  makeStoryClusteringVectors,
} from '@voucha/test-helpers/data-stores/psql/classifier-runs/story-clustering-fixture'
import { removeEvalSet } from '@voucha/test-helpers/data-stores/psql/eval-runs'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { createTestUser } from '@voucha/test-helpers/entities/users'
import { createTestRssFeed } from '@voucha/test-helpers/rss-feed-create'
import {
  makeOpenAIStructuredDecisionBody,
  makeStructuredDecisionResponse,
} from '@voucha/test-helpers/structured-decisions-fixtures'
import { describe, expect, it, onTestFinished, vi } from 'vitest'
import { prepareEvalDecision, runEvalDecision } from './decisions.mts'
import { addEvalCaseWithStoryCandidates } from './index.mts'

describe('story choice eval parity', () => {
  it('matches production Choice state and questions and decodes Choice Decisions responses', async () => {
    onTestFinished(overrideDynamicConfigFieldsForTest(evalConfig, { global_enabled: true }))
    const admin = await createTestUser({ administrator: true })
    const { storyClassifierId } = await createClassifierFixture()
    const evalSetId = await createEvalSet(admin.id, {
      classifierId: storyClassifierId,
      communityId: null,
      graderKind: 'story_choice',
    })
    onTestFinished(async () => {
      await removeEvalSet(evalSetId)
    })

    const { unit, at } = makeStoryClusteringVectors()
    const feed = await createTestRssFeed({ title: 'Parity Feed' })
    const story = await insertTestStory({ title: 'Existing Story' })
    const member = await createStoryClusteringItem({
      feedId: feed.id,
      embedding: at(0.95),
      title: 'Story member article',
      publishedAt: new Date('2026-06-01T08:00:00.000Z'),
    })
    await setTestItemStoryId(member.itemId, story.id)
    const standalone = await createStoryClusteringItem({
      feedId: feed.id,
      embedding: at(0.85),
      title: 'Standalone neighbor',
      publishedAt: new Date('2026-06-01T09:00:00.000Z'),
    })
    const incoming = await createStoryClusteringItem({
      feedId: feed.id,
      embedding: unit,
      title: 'Incoming article',
      publishedAt: new Date('2026-06-01T10:00:00.000Z'),
    })

    const prompt = 'Choose the matching story.'
    const incomingView = (await getRssFeedItemById(incoming.itemId, { readOnly: false }))!
    const memberView = (await getRssFeedItemById(member.itemId, { readOnly: false }))!
    const standaloneView = (await getRssFeedItemById(standalone.itemId, { readOnly: false }))!
    const prod = await buildStoryClusteringBindings({
      incomingItem: incomingView,
      candidates: [
        {
          candidate: { kind: 'story', storyId: story.id },
          item: memberView,
          storyPublishedAt: null,
        },
        {
          candidate: { kind: 'rss_feed_item', rssFeedItemId: standalone.itemId },
          item: standaloneView,
          storyPublishedAt: null,
        },
      ],
      promptTemplate: prompt,
    })

    const caseId = await addEvalCaseWithStoryCandidates(admin.id, {
      evalSetId,
      source: { kind: 'rss', id: incoming.itemId },
      priority: 'high',
      required: false,
    })
    const frozen = await getEvalCaseForRun(evalSetId, caseId, 'platform')
    expect(frozen.expected_labels).toEqual(['none'])

    const evalDecision = await prepareEvalDecision(prompt, frozen)
    expect(evalDecision.state).toBe(prod.state)
    expect(evalDecision.questions).toEqual([
      {
        id: 'story-clustering',
        type: 'choice',
        question: prod.bindings[0].question,
        criteria: prod.bindings[0].criteria.map(c => c.criterion),
      },
    ])

    const fetch = vi.fn<StructuredDecisionFetch>().mockResolvedValue(
      makeStructuredDecisionResponse(
        makeOpenAIStructuredDecisionBody({
          id: 'choice-decision-1',
          answers: [
            {
              name: 'story-clustering',
              type: 'choice',
              choice: `story:${story.id}`,
              confidence: 0.85,
              probabilities: [
                { value: `story:${story.id}`, probability: 0.85 },
                { value: `rss_feed_item:${standalone.itemId}`, probability: 0.05 },
                { value: 'none', probability: 0.1 },
              ],
            },
          ],
        }),
      ),
    )
    const result = await runEvalDecision('gpt-6-luna', evalDecision, { apiKey: 'test-key', fetch })
    expect(result).toMatchObject({
      result: {
        responseId: 'choice-decision-1',
        output: {
          scores: [
            { key: `story:${story.id}`, probability: 0.85 },
            { key: `rss_feed_item:${standalone.itemId}`, probability: 0.05 },
            { key: 'none', probability: 0.1 },
          ],
        },
      },
    })
  })

  it('captures and prepares content-only RSS candidates without title or description', async () => {
    onTestFinished(overrideDynamicConfigFieldsForTest(evalConfig, { global_enabled: true }))
    const admin = await createTestUser({ administrator: true })
    const { storyClassifierId } = await createClassifierFixture()
    const evalSetId = await createEvalSet(admin.id, {
      classifierId: storyClassifierId,
      communityId: null,
      graderKind: 'story_choice',
    })
    onTestFinished(async () => {
      await removeEvalSet(evalSetId)
    })

    const { unit, at } = makeStoryClusteringVectors()
    const feed = await createTestRssFeed({ title: 'Tech Wire' })
    const guid = `content-only-${randomUUID()}`
    const neighborData = {
      link: `https://example.com/${guid}`,
      guid,
      'content:encoded': '<p>Encoded neighbor body</p>',
    }
    const neighborSha = createRssFeedItemEmbeddingContent(neighborData).content_sha256
    const neighborId = await insertTestRssFeedItem({
      rssFeedId: feed.id,
      urlId: await createTestUrlWithHostname(),
      guid,
      itemData: neighborData,
      contentSha256: neighborSha,
      embedding: at(0.9),
      tokens: 10,
    })
    const incoming = await createStoryClusteringItem({
      feedId: feed.id,
      embedding: unit,
      title: 'Incoming article',
    })

    const caseId = await addEvalCaseWithStoryCandidates(admin.id, {
      evalSetId,
      source: { kind: 'rss', id: incoming.itemId },
      priority: 'medium',
      required: false,
    })
    const frozen = await getEvalCaseForRun(evalSetId, caseId, 'platform')
    const incomingView = (await getRssFeedItemById(incoming.itemId, { readOnly: false }))!
    const neighborView = (await getRssFeedItemById(neighborId, { readOnly: false }))!
    const prod = await buildStoryClusteringBindings({
      incomingItem: incomingView,
      candidates: [
        {
          candidate: { kind: 'rss_feed_item', rssFeedItemId: neighborId },
          item: neighborView,
          storyPublishedAt: null,
        },
      ],
      promptTemplate: 'Choose the matching story.',
    })
    const evalDecision = await prepareEvalDecision('Choose the matching story.', frozen)
    expect(evalDecision.state).toBe(prod.state)
  })
})
