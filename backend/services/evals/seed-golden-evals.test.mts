import { randomUUID } from 'node:crypto'
import { createRequest } from '@voucha/test-helpers/api/server'
import { createTestUser } from '@voucha/test-helpers/entities/users'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import type { QueryExecutor } from '@data-stores/psql'
import { boundsForCandidate, loadEffectiveBoundsForPrompts } from './bounds.mts'
import { requestEvalRun } from './admission.mts'
import { evalConfig } from './config.mts'
import { describe, expect, it, onTestFinished, vi } from 'vitest'
import { readGoldenCases } from '@voucha/test-helpers/data-stores/psql/eval-cases'
import {
  autotaggerGoldenFixtures,
  communityModerationGoldenFixtures,
  communityModerationGoldenRules,
  postClassifierGoldenFixtures,
  storyChoiceGoldenFixtures,
} from '@modules/eval-goldens'
import { seedGoldenEvals } from './seed-golden-evals.mts'

describe('seedGoldenEvals', () => {
  it('seeds each suite once with graded labels and admits both classifier runs', async () => {
    await evalConfig.waitForInitialization()
    onTestFinished(overrideDynamicConfigFieldsForTest(evalConfig, { global_enabled: true }))
    const request = createRequest()
    const admin = await createTestUser({ administrator: true })
    await request.authenticateAs(admin)
    // Page immediately above this test's sets even on a populated shared database.
    const prefix = randomUUID().slice(0, -1)
    const ids = {
      'autotagger-agent': `${prefix}1`,
      tagging: `${prefix}2`,
      'post-classifier': `${prefix}3`,
      'community-moderation': `${prefix}4`,
      'story-clustering': `${prefix}5`,
    }
    expect(await seedGoldenEvals(ids)).toBe(
      2 * autotaggerGoldenFixtures.length +
        postClassifierGoldenFixtures.length +
        communityModerationGoldenFixtures.length +
        storyChoiceGoldenFixtures.length,
    )
    expect(await seedGoldenEvals(ids)).toBe(0)
    const { body } = await request.get(`/api/v1/evals?before=${prefix}6`).expect(200)
    expect(body.results).toContainEqual(
      expect.objectContaining({
        id: ids['autotagger-agent'],
        classifier: 'autotagger-agent',
        grader_kind: 'topics',
        has_cases: true,
        prompt_id: expect.any(String),
        can_calibrate: false,
      }),
    )
    const enqueue = vi.fn<(jobId: string) => Promise<void>>().mockResolvedValue(undefined)
    async function admit(evalSetId: string) {
      const suite = body.results.find((row: { id: string }) => row.id === evalSetId)
      expect(suite.prompt_id).toEqual(expect.any(String))
      const job = await requestEvalRun(
        admin,
        {
          evalSetId,
          promptVersionIds: [suite.prompt_id],
          attempts: 3,
        },
        enqueue,
      )
      expect(enqueue).toHaveBeenCalledWith(job)
    }
    await admit(ids.tagging)
    await admit(ids['post-classifier'])
    await admit(ids['community-moderation'])
    await admit(ids['story-clustering'])
    const community = await readGoldenCases(ids['community-moderation'])
    expect(community).toHaveLength(communityModerationGoldenFixtures.length)
    expect(community.find(row => row.input_snapshot.body.includes('SAVE20'))).toMatchObject({
      slug: 'community-moderation',
      grader_kind: 'classifier',
      expected_labels: ['no-referral-links'],
      candidate_snapshot: expect.arrayContaining([
        expect.objectContaining({
          key: 'no-referral-links',
          body: communityModerationGoldenRules['no-referral-links'],
        }),
      ]),
    })
    const stories = await readGoldenCases(ids['story-clustering'])
    expect(stories).toHaveLength(storyChoiceGoldenFixtures.length)
    expect(stories.find(row => row.expected_labels[0] !== 'none')).toMatchObject({
      slug: 'story-clustering-classifier',
      grader_kind: 'story_choice',
    })
    const topics = await readGoldenCases(ids['autotagger-agent'])
    const tagging = await readGoldenCases(ids.tagging)
    const posts = await readGoldenCases(ids['post-classifier'])
    expect(topics).toHaveLength(autotaggerGoldenFixtures.length)
    expect(tagging).toHaveLength(autotaggerGoldenFixtures.length)
    expect(posts).toHaveLength(postClassifierGoldenFixtures.length)
    expect(topics.find(row => row.input_snapshot.rss_media_type)).toMatchObject({
      slug: 'autotagger-agent',
      grader_kind: 'topics',
      expected_labels: ['airport-lounges'],
      priority: 'low',
      candidate_snapshot: expect.arrayContaining([
        {
          syntheticTopicSlug: 'airport-lounges',
          key: 'airport-lounges',
          title: 'Airport lounges',
          body: '',
        },
      ]),
    })
    const lounge = tagging.find(row => row.input_snapshot.rss_media_type)!
    expect(lounge).toMatchObject({
      candidate_snapshot: expect.arrayContaining([
        expect.objectContaining({
          key: 'topic:airport-lounges',
          acceptableBands: ['at-or-above-upper', 'between'],
        }),
        expect.objectContaining({
          key: 'topic:home-cooking',
          acceptableBands: ['below-lower', 'between'],
        }),
      ]),
      slug: 'tagging',
      grader_kind: 'classifier',
      expected_labels: ['topic:airport-lounges'],
    })
    const promptId = randomUUID()
    const query = vi.fn<() => Promise<{ rows: unknown[] }>>(async () => ({
      rows: [
        {
          prompt_version_id: promptId,
          candidate_id: randomUUID(),
          threshold_id: randomUUID(),
          topic_id: randomUUID(),
          topic_slug: 'airport-lounges',
          story_id: null,
          lower: 0.1,
          upper: 0.9,
        },
      ],
    }))
    const bounds = await loadEffectiveBoundsForPrompts({
      query: query as unknown as QueryExecutor,
      classifierId: randomUUID(),
      communityId: null,
      prompts: [
        { id: promptId, candidate_kind: 'topic', lower_threshold: 0.25, upper_threshold: 0.75 },
      ],
      cases: [lounge],
    })
    expect(query).toHaveBeenCalledWith(
      expect.any(String),
      expect.arrayContaining([expect.arrayContaining(['airport-lounges'])]),
    )
    expect(boundsForCandidate(bounds.get(promptId)!, lounge.expected_labels[0]!)).toEqual({
      lower: 0.1,
      upper: 0.9,
    })
    expect(posts.find(row => row.input_snapshot.body.includes('80,000'))).toMatchObject({
      candidate_snapshot: expect.arrayContaining([
        expect.objectContaining({
          key: 'topic:selling',
          acceptableBands: ['at-or-above-upper', 'between'],
        }),
      ]),
      slug: 'post-classifier',
      grader_kind: 'classifier',
      expected_labels: ['topic:selling'],
      priority: 'high',
    })
    expect(posts.find(row => row.expected_labels.includes('topic:vague-post'))?.priority).toBe(
      'medium',
    )
  })
})
