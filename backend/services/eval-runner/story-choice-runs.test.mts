import { geminiTextConfig } from '@services/ai-usage/gemini-config'
import { createEvalSet } from '@services/evals/sets'
import { listEvalAttempts, listEvalRuns, scoreEvalRun } from '@services/evals'
import { evalConfig } from '@services/evals/config'
import { getEvalSetThresholds } from '@services/evals/precision-floor'
import { insertTestStory, setTestItemStoryId } from '@voucha/test-helpers'
import { createClassifierFixture } from '@voucha/test-helpers/data-stores/psql/classifiers'
import {
  createStoryClusteringItem,
  makeStoryClusteringVectors,
} from '@voucha/test-helpers/data-stores/psql/classifier-runs/story-clustering-fixture'
import { createEvalPrompt, makeEvalDue } from '@voucha/test-helpers/data-stores/psql/eval-runner'
import { removeEvalSet } from '@voucha/test-helpers/data-stores/psql/eval-runs'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { response as evalResponse } from '@voucha/test-helpers/entities/eval-worker'
import { createTestUser } from '@voucha/test-helpers/entities/users'
import { createTestRssFeed } from '@voucha/test-helpers/rss-feed-create'
import { describe, expect, it, onTestFinished, vi } from 'vitest'
import type { Dependencies } from './dispatch.mts'
import type { prepareEvalDecision, runEvalDecision } from './decisions.mts'
import { addEvalCaseWithStoryCandidates, processEvalJob, requestEvalRun } from './index.mts'

async function createRunSuite(provider: 'openai' | 'anthropic' | 'gemini' | 'flash') {
  onTestFinished(overrideDynamicConfigFieldsForTest(evalConfig, { global_enabled: true }))
  const admin = await createTestUser({ administrator: true })
  const { storyClassifierId } = await createClassifierFixture()
  const promptVersionId = await createEvalPrompt(storyClassifierId, provider, undefined, {
    lower: 0.65,
    upper: 0.95,
  })
  const evalSetId = await createEvalSet(admin, {
    classifierId: storyClassifierId,
    communityId: null,
    graderKind: 'story_choice',
    precisionFloor: 0.8,
  })
  onTestFinished(async () => {
    await removeEvalSet(evalSetId)
  })
  return { admin, promptVersionId, evalSetId }
}

describe('story choice eval runs (real PG)', () => {
  it.each(['openai', 'gemini'] as const)(
    'calibrates the lower bound with %s Decisions',
    async provider => {
      onTestFinished(overrideDynamicConfigFieldsForTest(geminiTextConfig, { enabled: true }))
      const { admin, promptVersionId, evalSetId } = await createRunSuite(provider)
      const { unit, at } = makeStoryClusteringVectors()
      const feed = await createTestRssFeed({})
      const story = await insertTestStory()
      const member = await createStoryClusteringItem({
        feedId: feed.id,
        embedding: at(0.92),
        title: 'Member article',
      })
      await setTestItemStoryId(member.itemId, story.id)
      const positiveItem = await createStoryClusteringItem({
        feedId: feed.id,
        embedding: unit,
        title: 'Positive article',
      })
      await setTestItemStoryId(positiveItem.itemId, story.id)
      const noneVectors = makeStoryClusteringVectors()
      const noneNeighbor = await createStoryClusteringItem({
        feedId: feed.id,
        embedding: noneVectors.at(0.88),
        title: 'Unrelated neighbor',
      })
      const noneItem = await createStoryClusteringItem({
        feedId: feed.id,
        embedding: noneVectors.unit,
        title: 'Negative article',
      })

      const posCase = await addEvalCaseWithStoryCandidates(admin, {
        evalSetId,
        source: { kind: 'rss', id: positiveItem.itemId },
        priority: 'high',
        required: true,
      })
      const negCase = await addEvalCaseWithStoryCandidates(admin, {
        evalSetId,
        source: { kind: 'rss', id: noneItem.itemId },
        expectedLabels: ['none'],
        priority: 'medium',
        required: false,
      })

      const job = await requestEvalRun(admin, {
        evalSetId,
        promptVersionIds: [promptVersionId],
        attempts: 3,
      })
      // 0.75 clears default_lower_threshold (0.65) even though default_upper_threshold is 0.95.
      const decide = vi.fn<typeof runEvalDecision>(
        async (_model: string, req: Awaited<ReturnType<typeof prepareEvalDecision>>) => {
          const criteria = req.questions[0]!.type === 'choice' ? req.questions[0]!.criteria : []
          const isPositive = req.state.includes('Positive article')
          return {
            result: {
              ...evalResponse('openai'),
              provider,
              model: _model,
              serviceTier: provider === 'gemini' ? 'gemini-api' : 'default',
              output: {
                scores: criteria.map(key => {
                  if (key === 'none') return { key, probability: isPositive ? 0.25 : 0.45 }
                  if (isPositive && key === `story:${story.id}`) return { key, probability: 0.75 }
                  if (!isPositive && key === `rss_feed_item:${noneNeighbor.itemId}`)
                    return { key, probability: 0.55 }
                  return { key, probability: 0.05 }
                }),
              },
            },
          }
        },
      )
      const deps = { decide, checkCap: async () => null }
      await processEvalJob(job, deps)
      await processEvalJob(job, deps)

      const {
        results: [run],
      } = await listEvalRuns(admin, evalSetId)
      expect(run).toMatchObject({ status: 'completed', is_production_equivalent: true })

      const posAttempts = await listEvalAttempts(admin, {
        evalSetId,
        runId: run!.id,
        promptVersionId,
        caseId: posCase,
      })
      expect(posAttempts.results).toHaveLength(3)
      expect(posAttempts.results[0]).toMatchObject({
        passed: true,
        candidate_scores: { [`story:${story.id}`]: 0.75 },
        grader_detail: {
          kind: 'story_choice',
          threshold: 0.65,
          chosen: `story:${story.id}`,
          expected: `story:${story.id}`,
        },
      })

      const negAttempts = await listEvalAttempts(admin, {
        evalSetId,
        runId: run!.id,
        promptVersionId,
        caseId: negCase,
      })
      expect(negAttempts.results).toHaveLength(2)
      expect(negAttempts.results[0]).toMatchObject({
        passed: true,
        grader_detail: { kind: 'story_choice', chosen: 'none', expected: 'none' },
      })

      const allAttempts = [...posAttempts.results, ...negAttempts.results]
      const scored = await scoreEvalRun(run!, [promptVersionId], run!.planned_cases, allAttempts)
      expect(scored.verdict).toBe('met')

      const thresholds = await getEvalSetThresholds(
        admin,
        evalSetId,
        promptVersionId,
        [
          { id: posCase, expected_labels: [`story:${story.id}`] },
          { id: negCase, expected_labels: ['none'] },
        ],
        allAttempts,
      )
      expect(thresholds).toMatchObject({
        upper: [],
        suggestion: { lower: 0.75, upper: null },
        reason: null,
      })
    },
  )

  it.each(['anthropic', 'gemini'] as const)(
    'batches frozen story_choice cases with %s and excludes non-equivalent scores from thresholds',
    async provider => {
      const { admin, promptVersionId, evalSetId } = await createRunSuite(
        provider === 'gemini' ? 'flash' : provider,
      )
      const caseId = await addEvalCaseWithStoryCandidates(admin, {
        evalSetId,
        source: { kind: 'custom', title: 'Incoming custom', body: 'Body text' },
        expectedLabels: ['story:s1'],
        candidates: [
          {
            key: 'story:s1',
            title: 'Candidate story',
            body: 'Candidate body',
            candidateKind: 'story',
            storyId: 's1',
          },
        ],
        priority: 'medium',
        required: false,
      })

      const job = await requestEvalRun(admin, {
        evalSetId,
        promptVersionIds: [promptVersionId],
        attempts: 3,
      })
      const submit = vi.fn<NonNullable<Dependencies['submit']>>(
        async () => `${provider}-story-batch`,
      )
      await processEvalJob(job, { checkCap: async () => null, submit })
      const inputs = submit.mock.calls.flatMap(([, items]) => items.map(item => item.request.input))
      expect(inputs).toHaveLength(2)
      expect(inputs[0]).toContain('Candidate key: story:s1')

      await makeEvalDue(job)
      await processEvalJob(job, {
        poll: async (_, __, items) =>
          new Map(
            items.map(item => [
              item.id,
              {
                result: {
                  ...evalResponse(),
                  provider,
                  output: item.request.parse({
                    scores: [
                      { key: 'story:s1', probability: 0.8 },
                      { key: 'none', probability: 0.2 },
                    ],
                  }),
                },
              },
            ]),
          ),
      })

      const {
        results: [run],
      } = await listEvalRuns(admin, evalSetId)
      expect(run).toMatchObject({ status: 'completed', is_production_equivalent: false })

      const { results } = await listEvalAttempts(admin, {
        evalSetId,
        runId: run!.id,
        promptVersionId,
        caseId,
      })
      expect(results).toHaveLength(2)
      expect(results[0]).toMatchObject({
        passed: true,
        candidate_scores: { 'story:s1': 0.8 },
        grader_detail: { kind: 'story_choice', chosen: 'story:s1', expected: 'story:s1' },
      })

      const thresholds = await getEvalSetThresholds(
        admin,
        evalSetId,
        promptVersionId,
        [{ id: caseId, expected_labels: ['story:s1'] }],
        results,
      )
      expect(thresholds).toMatchObject({
        lower: [],
        upper: [],
        suggestion: null,
        reason: 'insufficient_evidence',
      })
    },
  )
})
