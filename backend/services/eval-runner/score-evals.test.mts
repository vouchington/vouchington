import { randomUUID } from 'node:crypto'
import { write } from '@data-stores/psql'
import type { StructuredDecisionFetch } from '@modules/structured-decisions'
import { addEvalCase, createEvalSet, listEvalAttempts, listEvalRuns } from '@services/evals'
import { evalConfig } from '@services/evals/config'
import { makeEvalDue } from '@voucha/test-helpers/data-stores/psql/eval-runner'
import { removeEvalSet } from '@voucha/test-helpers/data-stores/psql/eval-runs'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { createTestTopic } from '@voucha/test-helpers/entities/create-test-entities'
import { response } from '@voucha/test-helpers/entities/eval-worker'
import { createTestUser } from '@voucha/test-helpers/entities/users'
import {
  makeOpenAIStructuredDecisionBody,
  makeStructuredDecisionResponse,
} from '@voucha/test-helpers/structured-decisions-fixtures'
import { describe, expect, it, onTestFinished, vi } from 'vitest'
import { runEvalDecision } from './decisions.mts'
import { processEvalJob, requestEvalRun } from './index.mts'

async function createScoreClassifierFixture(owner: Awaited<ReturnType<typeof createTestUser>>) {
  const topic = await createTestTopic({ user: owner, name: `Score topic ${randomUUID()}` })
  const {
    rows: [classifier],
  } = await write<{ id: string }>(
    `/* createScoreClassifierFixture */
     INSERT INTO classifiers (slug, primitive, candidate_kind, activated_at)
     VALUES ($1, 'score', 'topic', CURRENT_TIMESTAMP)
     RETURNING id`,
    [`score-classifier-${randomUUID()}`],
  )
  const classifierId = classifier!.id
  const {
    rows: [prompt],
  } = await write<{ id: string }>(
    `/* createScoreClassifierPrompt */
     INSERT INTO classifier_prompt_versions (
       classifier_id, prompt, model_class, model_version,
       default_lower_threshold, default_upper_threshold, activated_at
     ) VALUES ($1, 'Score {{candidate}}.', 'openai/luna', '6', 0.2500, 0.7500, CURRENT_TIMESTAMP)
     RETURNING id`,
    [classifierId],
  )
  const promptVersionId = prompt!.id
  const {
    rows: [candidate],
  } = await write<{ id: string }>(
    `/* createScoreClassifierCandidate */
     INSERT INTO classifier_candidates (classifier_id, candidate_kind, topic_id)
     VALUES ($1, 'topic', $2)
     RETURNING id`,
    [classifierId, topic.id],
  )
  const candidateId = candidate!.id
  await write(
    `/* createScoreClassifierThreshold */
     INSERT INTO classifier_candidate_thresholds (classifier_id, candidate_id, prompt_version_id)
     VALUES ($1, $2, $3)`,
    [classifierId, candidateId, promptVersionId],
  )
  const {
    rows: [batchPrompt],
  } = await write<{ id: string }>(
    `/* createScoreClassifierBatchPrompt */
     INSERT INTO classifier_prompt_versions (
       classifier_id, prompt, model_class, model_version,
       default_lower_threshold, default_upper_threshold
     ) VALUES ($1, 'Score {{candidate}}.', 'claude/haiku', NULL, 0.2500, 0.7500)
     RETURNING id`,
    [classifierId],
  )
  return { classifierId, promptVersionId, batchPromptVersionId: batchPrompt!.id, candidateId }
}

function makeScoreAnswer(threeLevel: number, defaultScale: number) {
  return [
    {
      name: 'three-level',
      type: 'score',
      score: threeLevel,
      confidence: 0.9,
      probabilities: [
        { value: 0, label: 'low', probability: 0.1 },
        { value: 1, label: 'medium', probability: 0.2 },
        { value: 2, label: 'high', probability: 0.7 },
      ],
    },
    {
      name: 'default-scale',
      type: 'score',
      score: defaultScale,
      confidence: 0.8,
      probabilities: [
        { value: 0, label: 'does not apply', probability: 0.8 },
        { value: 1, label: 'applies', probability: 0.2 },
      ],
    },
  ]
}

describe('score classifier evals', () => {
  it('grades score classifiers across default and custom multi-level criteria', async () => {
    onTestFinished(overrideDynamicConfigFieldsForTest(evalConfig, { admin_enabled: true }))
    const admin = await createTestUser({ administrator: true })
    const { classifierId, promptVersionId, batchPromptVersionId, candidateId } =
      await createScoreClassifierFixture(admin)

    const evalSetId = await createEvalSet(admin.id, {
      classifierId,
      communityId: null,
      graderKind: 'classifier',
    })
    onTestFinished(async () => {
      await removeEvalSet(evalSetId)
    })

    const caseId = await addEvalCase(admin.id, {
      evalSetId,
      source: { kind: 'custom', title: 'Quality review', body: 'Thorough analysis.' },
      priority: 'medium',
      required: false,
      expectedLabels: ['three-level'],
      candidates: [
        {
          key: 'three-level',
          candidateId,
          title: 'Depth',
          body: 'Depth',
          criteria: [
            { value: 0, description: 'low' },
            { value: 1, description: 'medium' },
            { value: 2, description: 'high' },
          ],
        },
        { key: 'default-scale', title: 'Off-topic', body: 'Off-topic' },
      ],
    })

    const job = await requestEvalRun(admin.id, {
      evalSetId,
      promptVersionIds: [promptVersionId, batchPromptVersionId],
      attempts: 3,
    })

    const scoreQueue = [
      makeScoreAnswer(1.8, 0.2), // 0.9 > 0.75 & 0.2 < 0.25 -> pass
      makeScoreAnswer(1.5, 0.2), // 0.75 === upper -> neutral -> fail
      makeScoreAnswer(1.9, 0.25), // 0.25 === lower -> neutral -> fail
    ]
    const fetch = vi.fn<StructuredDecisionFetch>(async () =>
      makeStructuredDecisionResponse(
        makeOpenAIStructuredDecisionBody({ answers: scoreQueue.shift() }),
      ),
    )

    // Round 1: OpenAI (1 pass, 1 fail -> undecided), Anthropic (attempt 1 pass, attempt 2 invalid 2.1 -> undecided).
    await processEvalJob(job, {
      checkCap: async () => null,
      decide: (model, req) => runEvalDecision(model, req, { apiKey: 'test-key', fetch }),
    })
    await processEvalJob(job, { checkCap: async () => null, submit: async () => 'score-batch-1' })
    await makeEvalDue(job)
    await processEvalJob(job, {
      poll: async (_, __, items) =>
        new Map(
          items.map((item, idx) => [
            item.id,
            {
              result: {
                ...response('anthropic'),
                output:
                  idx === 1
                    ? {
                        scores: [
                          { key: 'three-level', score: 2.1 },
                          { key: 'default-scale', score: 0.1 },
                        ],
                      }
                    : item.request.parse({
                        scores: [
                          { key: 'three-level', score: 1.8 },
                          { key: 'default-scale', score: 0.1 },
                        ],
                      }),
              },
            },
          ]),
        ),
    })
    // Round 2: OpenAI attempt 3 (0.25 === lower -> fail), Anthropic attempt 3 (pass).
    await processEvalJob(job, {
      checkCap: async () => null,
      decide: (model, req) => runEvalDecision(model, req, { apiKey: 'test-key', fetch }),
    })
    await processEvalJob(job, { checkCap: async () => null, submit: async () => 'score-batch-2' })
    await makeEvalDue(job)
    await processEvalJob(job, {
      poll: async (_, __, items) =>
        new Map(
          items.map(item => [
            item.id,
            {
              result: {
                ...response('anthropic'),
                output: item.request.parse({
                  scores: [
                    { key: 'three-level', score: 1.8 },
                    { key: 'default-scale', score: 0.1 },
                  ],
                }),
              },
            },
          ]),
        ),
    })

    const {
      results: [run],
    } = await listEvalRuns(admin.id, evalSetId)
    expect(run?.arms[0]?.effective_bounds?.candidates['three-level']).toMatchObject({
      lower: 0.25,
      upper: 0.75,
      candidate_id: candidateId,
    })

    const openaiAttempts = (
      await listEvalAttempts(admin.id, { evalSetId, runId: run!.id, promptVersionId, caseId })
    ).results
    expect(openaiAttempts.map(a => a.passed)).toEqual([false, false, true])
    expect(openaiAttempts[2]).toMatchObject({
      candidate_scores: { 'three-level': 0.9, 'default-scale': 0.2 },
      grader_detail: {
        primitive: 'score',
        raw_scores: { 'three-level': 1.8, 'default-scale': 0.2 },
      },
    })

    const batchAttempts = (
      await listEvalAttempts(admin.id, {
        evalSetId,
        runId: run!.id,
        promptVersionId: batchPromptVersionId,
        caseId,
      })
    ).results
    expect(batchAttempts.map(a => a.passed)).toEqual([true, null, true])
    expect(batchAttempts[1]?.error_kind).toBe('invalid_output')
  })
})
