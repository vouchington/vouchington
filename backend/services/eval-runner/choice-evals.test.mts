import { write } from '@data-stores/psql'
import type { pollJsonBatch } from '@modules/model-providers/batch'
import type { StructuredDecisionFetch } from '@modules/structured-decisions'
import { addEvalCase, createEvalSet, listEvalAttempts, listEvalRuns } from '@services/evals'
import { evalConfig } from '@services/evals/config'
import { createClassifierFixture } from '@voucha/test-helpers/data-stores/psql/classifiers'
import { makeEvalDue } from '@voucha/test-helpers/data-stores/psql/eval-runner'
import { removeEvalSet } from '@voucha/test-helpers/data-stores/psql/eval-runs'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { response } from '@voucha/test-helpers/entities/eval-worker'
import { createTestUser } from '@voucha/test-helpers/entities/users'
import {
  makeOpenAIStructuredDecisionBody,
  makeStructuredDecisionResponse,
} from '@voucha/test-helpers/structured-decisions-fixtures'
import { describe, expect, it, onTestFinished, vi } from 'vitest'
import { prepareEvalDecision, runEvalDecision } from './decisions.mts'
import { processEvalJob, requestEvalRun } from './index.mts'

describe('choice classifier evals', () => {
  it('grades choice classifiers across Decisions and JSON batch paths including none', async () => {
    onTestFinished(overrideDynamicConfigFieldsForTest(evalConfig, { admin_enabled: true }))
    const admin = await createTestUser({ administrator: true })
    const fixture = await createClassifierFixture()
    await fixture.activateClassifierConfigurations()

    const evalSetId = await createEvalSet(admin.id, {
      classifierId: fixture.storyClassifierId,
      communityId: null,
      graderKind: 'classifier',
    })
    onTestFinished(async () => {
      await removeEvalSet(evalSetId)
    })

    const insertChoicePrompt = async (prompt: string) =>
      (
        await write<{ id: string }>(
          `/* insertChoicePrompt */
           INSERT INTO classifier_prompt_versions (
             classifier_id, prompt, model_class, model_version,
             default_lower_threshold, default_upper_threshold
           ) VALUES ($1, $2, 'claude/haiku', NULL, 0.25, 0.75)
           RETURNING id`,
          [fixture.storyClassifierId, prompt],
        )
      ).rows[0]!.id

    const invalidChoicePrompt = await insertChoicePrompt('Invalid {{candidate}} prompt.')
    const draftChoicePrompt = await insertChoicePrompt('Pick the matching candidate story or none.')

    const storyKey = `story:${fixture.storyId}`
    const candidates = [
      { key: storyKey, candidateId: fixture.storyCandidateId, title: 'Launch', body: 'Details' },
      { key: 'story-other', title: 'Other', body: 'Unrelated news' },
    ]
    const matchCaseId = await addEvalCase(admin.id, {
      evalSetId,
      source: { kind: 'custom', title: 'Incoming news', body: 'Same launch event.' },
      priority: 'high',
      required: true,
      expectedLabels: [storyKey],
      candidates,
    })

    await expect(
      prepareEvalDecision(
        'Invalid {{candidate}}',
        {
          id: matchCaseId,
          input_snapshot: { title: 't', body: 'b' },
          candidate_snapshot: candidates,
          expected_labels: [storyKey],
        },
        false,
        'choice',
      ),
    ).rejects.toThrow(TypeError)

    const emptyNoneCaseId = await addEvalCase(admin.id, {
      evalSetId,
      source: { kind: 'custom', title: 'Brand new event', body: 'Matches nothing.' },
      priority: 'medium',
      required: false,
      expectedLabels: [],
      candidates,
    })
    const explicitNoneCaseId = await addEvalCase(admin.id, {
      evalSetId,
      source: { kind: 'custom', title: 'Also new', body: 'Explicit none expected.' },
      priority: 'medium',
      required: false,
      expectedLabels: ['none'],
      candidates,
    })

    await expect(
      requestEvalRun(admin.id, {
        evalSetId,
        promptVersionIds: [invalidChoicePrompt],
        pilotCaseId: matchCaseId,
      }),
    ).rejects.toMatchObject({ status: 400 })

    const runOpenAIPilot = async (
      pilotCaseId: string,
      chosen: string,
      probs: [number, number, number],
    ) => {
      const job = await requestEvalRun(admin.id, {
        evalSetId,
        promptVersionIds: [fixture.storyPromptVersionId],
        pilotCaseId,
      })
      const fetch = vi.fn<StructuredDecisionFetch>(async () =>
        makeStructuredDecisionResponse(
          makeOpenAIStructuredDecisionBody({
            answers: [
              {
                name: 'choice',
                type: 'choice',
                choice: chosen,
                confidence: Math.max(...probs),
                probabilities: [
                  { value: storyKey, probability: probs[0] },
                  { value: 'story-other', probability: probs[1] },
                  { value: 'none', probability: probs[2] },
                ],
              },
            ],
          }),
        ),
      )
      await processEvalJob(job, {
        checkCap: async () => null,
        decide: (model, req) => runEvalDecision(model, req, { apiKey: 'test-key', fetch }),
      })
      return (await listEvalRuns(admin.id, evalSetId)).results[0]!
    }

    const matchPilotRun = await runOpenAIPilot(matchCaseId, storyKey, [0.82, 0.1, 0.08])
    const nonePilotRun = await runOpenAIPilot(emptyNoneCaseId, 'none', [0.12, 0.1, 0.78])

    const batchJob = await requestEvalRun(admin.id, {
      evalSetId,
      promptVersionIds: [draftChoicePrompt],
      attempts: 3,
    })
    const pollBatch: NonNullable<typeof pollJsonBatch<unknown>> = async (_, __, items) =>
      new Map(
        items.map(item => {
          if (item.id.startsWith(matchCaseId)) {
            return [
              item.id,
              {
                result: {
                  ...response('anthropic'),
                  output: item.request.parse({
                    choice: 'story-other',
                    scores: [
                      { key: storyKey, probability: 0.3 },
                      { key: 'story-other', probability: 0.6 },
                      { key: 'none', probability: 0.1 },
                    ],
                  }),
                },
              },
            ]
          }
          if (item.id.startsWith(explicitNoneCaseId)) {
            const pick = item.id.endsWith('_1') ? 'none' : storyKey
            return [
              item.id,
              {
                result: {
                  ...response('anthropic'),
                  output: item.request.parse({
                    choice: pick,
                    scores: [
                      { key: storyKey, probability: pick === storyKey ? 0.7 : 0.1 },
                      { key: 'story-other', probability: 0.2 },
                      { key: 'none', probability: pick === 'none' ? 0.8 : 0.1 },
                    ],
                  }),
                },
              },
            ]
          }
          return [
            item.id,
            {
              result: {
                ...response('anthropic'),
                output: {
                  choice: 'unknown-candidate',
                  scores: [
                    { key: storyKey, probability: 0.5 },
                    { key: 'story-other', probability: 0.5 },
                  ],
                },
              },
            },
          ]
        }),
      )

    await processEvalJob(batchJob, { checkCap: async () => null, submit: async () => 'choice-1' })
    await makeEvalDue(batchJob)
    await processEvalJob(batchJob, { poll: pollBatch })
    await processEvalJob(batchJob, { checkCap: async () => null, submit: async () => 'choice-2' })
    await makeEvalDue(batchJob)
    await processEvalJob(batchJob, { poll: pollBatch })
    const batchRun = (await listEvalRuns(admin.id, evalSetId)).results[0]!

    expect(matchPilotRun.arms[0]?.effective_bounds?.candidates[storyKey]).toMatchObject({
      lower: 0.25,
      upper: 0.75,
      candidate_id: fixture.storyCandidateId,
    })

    const getAttempts = (runId: string, promptVersionId: string, caseId: string) =>
      listEvalAttempts(admin.id, { evalSetId, runId, promptVersionId, caseId }).then(r => r.results)

    expect(
      (await getAttempts(matchPilotRun.id, fixture.storyPromptVersionId, matchCaseId))[0],
    ).toMatchObject({
      passed: true,
      candidate_scores: { [storyKey]: 0.82, 'story-other': 0.1 },
      grader_detail: {
        primitive: 'choice',
        expected: storyKey,
        selected: storyKey,
        none_probability: 0.08,
      },
    })
    expect(
      (await getAttempts(nonePilotRun.id, fixture.storyPromptVersionId, emptyNoneCaseId))[0],
    ).toMatchObject({
      passed: true,
      candidate_scores: { [storyKey]: 0.12, 'story-other': 0.1 },
      grader_detail: {
        primitive: 'choice',
        expected: 'none',
        selected: 'none',
        none_probability: 0.78,
      },
    })
    expect(
      (await getAttempts(batchRun.id, draftChoicePrompt, matchCaseId)).map(a => a.passed),
    ).toEqual([false, false])
    expect(
      (await getAttempts(batchRun.id, draftChoicePrompt, explicitNoneCaseId)).map(a => a.passed),
    ).toEqual([false, false, true])
    expect(
      (await getAttempts(batchRun.id, draftChoicePrompt, emptyNoneCaseId)).map(a => a.error_kind),
    ).toEqual(['invalid_output', 'invalid_output', 'invalid_output'])
  })
})
