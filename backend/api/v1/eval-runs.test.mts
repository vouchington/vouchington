import { randomUUID } from 'node:crypto'
import { describe, it, expect, onTestFinished } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import { createTestTopic, createTestUser } from '@voucha/test-helpers'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { evalConfig } from '@services/evals/config'
import { recordEvalRun } from '@services/evals'
import { processEvalJob, requestEvalRun } from '@services/eval-runner'
import { createClassifierFixture } from '../../test-helpers/data-stores/psql/classifiers.mts'
import {
  addTopicCandidate,
  createEvalPrompt,
} from '../../test-helpers/data-stores/psql/eval-runner.mts'

type RunInput = Parameters<typeof recordEvalRun>[1]
function openAiArm(
  prompt_version_id: string,
  effective_bounds?: RunInput['arms'][number]['effective_bounds'],
) {
  return {
    prompt_version_id,
    provider: 'openai' as const,
    model: 'fixture',
    provider_batch_ids: [],
    is_production_equivalent: true,
    ...(effective_bounds ? { effective_bounds } : {}),
  }
}

function completedRun(
  userId: string,
  evalSetId: string,
  caseIds: string[],
  arms: RunInput['arms'],
  scores: {
    eval_case_id: string
    prompt_version_id: string
    candidate_scores: Record<string, number>
  }[],
) {
  return recordEvalRun(
    userId,
    {
      eval_set_id: evalSetId,
      is_complete_suite: true,
      planned_cases: caseIds.map(id => ({ id, priority: 'high', required: true })),
      attempts_per_arm: 1,
      status: 'completed',
      byo_key_id: null,
      agent_cost_microunits: 0,
      judge_cost_microunits: 0,
      arms,
    },
    scores.map(s => ({
      ...s,
      attempt_number: 1,
      passed: true,
      error_kind: null,
      raw_output: null,
      grader_detail: {},
      cost_microunits: 0,
    })),
  )
}

async function createCases(
  request: ReturnType<typeof createRequest>,
  path: string,
  specs: {
    title: string
    candidates: { key: string; title: string; body: string }[]
    expectedLabels: string[]
  }[],
) {
  const ids: string[] = []
  for (const spec of specs) {
    const created = await request
      .post(`${path}/cases`)
      .send({
        source: { kind: 'custom', title: spec.title, body: spec.title },
        candidates: spec.candidates,
        expectedLabels: spec.expectedLabels,
        priority: 'medium',
        required: false,
      })
      .expect(200)
    ids.push(created.body.id)
  }
  return ids
}

async function setupSuite() {
  await evalConfig.waitForInitialization()
  onTestFinished(overrideDynamicConfigFieldsForTest(evalConfig, { admin_enabled: true }))
  const user = await createTestUser({ administrator: true })
  const request = createRequest()
  await request.authenticateAs(user)
  const fixture = await createClassifierFixture()
  await fixture.activateClassifierConfigurations()
  const {
    body: { id: setId },
  } = await request.post('/api/v1/evals').send({ classifier: fixture.classifierSlug }).expect(200)
  return { user, request, fixture, setId, path: `/api/v1/evals/${setId}` }
}

describe('eval run threshold calibration', () => {
  it('scopes GET and POST thresholds by candidateId across aliases without pooling', async () => {
    const { user, request, fixture, setId, path } = await setupSuite()
    const secondTopic = await createTestTopic({ user, name: `Scoped topic ${randomUUID()}` })
    const secondCandidateId = await addTopicCandidate(
      fixture.classifierId,
      secondTopic.id,
      fixture.promptVersionId,
    )
    const aliasKey = `topic:${randomUUID()}`
    const ids = await createCases(request, path, [
      {
        title: 'C1',
        candidates: [
          { key: fixture.topicCandidateId, title: 'A', body: 'A?' },
          { key: secondCandidateId, title: 'B', body: 'B?' },
        ],
        expectedLabels: [fixture.topicCandidateId],
      },
      {
        title: 'C2',
        candidates: [
          { key: aliasKey, title: 'A alias', body: 'A?' },
          { key: secondCandidateId, title: 'B', body: 'B?' },
        ],
        expectedLabels: [secondCandidateId],
      },
    ])
    const bounds = { lower: 0.25, upper: 0.75 }
    const runId = await completedRun(
      user.id,
      setId,
      ids,
      [
        openAiArm(fixture.promptVersionId, {
          default: bounds,
          candidates: {
            [fixture.topicCandidateId]: { candidate_id: fixture.topicCandidateId, ...bounds },
            [aliasKey]: { candidate_id: fixture.topicCandidateId, ...bounds },
            [secondCandidateId]: { candidate_id: secondCandidateId, ...bounds },
          },
        }),
      ],
      [
        {
          eval_case_id: ids[0]!,
          prompt_version_id: fixture.promptVersionId,
          candidate_scores: { [fixture.topicCandidateId]: 0.95, [secondCandidateId]: 0.3 },
        },
        {
          eval_case_id: ids[1]!,
          prompt_version_id: fixture.promptVersionId,
          candidate_scores: { [aliasKey]: 0.15, [secondCandidateId]: 0.85 },
        },
      ],
    )
    const thresholdsUrl = `${path}/runs/${runId}/${fixture.promptVersionId}/thresholds`
    const unscoped = await request.get(thresholdsUrl).expect(200)
    expect(unscoped.body).toMatchObject({ suggestion: null, reason: 'candidate_required' })

    const scopedPreview = await request
      .get(thresholdsUrl)
      .query({ candidateId: fixture.topicCandidateId })
      .expect(200)
    expect(scopedPreview.body.suggestion).toEqual({ lower: 0.1501, upper: 0.9499 })

    const applied = await request
      .post(thresholdsUrl)
      .send({ candidateId: fixture.topicCandidateId })
      .expect(200)
    expect(applied.body).toMatchObject({
      outcome: 'changed',
      threshold: { effective_lower_threshold: 0.1501, effective_upper_threshold: 0.9499 },
    })

    const missingCandidateId = randomUUID()
    await request.get(thresholdsUrl).query({ candidateId: missingCandidateId }).expect(409)
    await request.post(thresholdsUrl).send({ candidateId: missingCandidateId }).expect(409)
  })

  it('keeps unscoped GET threshold suggestions when a run binds a single candidate', async () => {
    const { user, request, fixture, setId, path } = await setupSuite()
    const onlyCandidate = [{ key: fixture.topicCandidateId, title: 'A', body: 'A?' }]
    const ids = await createCases(request, path, [
      { title: 'Pos', candidates: onlyCandidate, expectedLabels: [fixture.topicCandidateId] },
      { title: 'Neg', candidates: onlyCandidate, expectedLabels: [] },
    ])
    const bounds = { lower: 0.25, upper: 0.75 }
    const runId = await completedRun(
      user.id,
      setId,
      ids,
      [
        openAiArm(fixture.promptVersionId, {
          default: bounds,
          candidates: {
            [fixture.topicCandidateId]: { candidate_id: fixture.topicCandidateId, ...bounds },
          },
        }),
      ],
      [
        {
          eval_case_id: ids[0]!,
          prompt_version_id: fixture.promptVersionId,
          candidate_scores: { [fixture.topicCandidateId]: 0.95 },
        },
        {
          eval_case_id: ids[1]!,
          prompt_version_id: fixture.promptVersionId,
          candidate_scores: { [fixture.topicCandidateId]: 0.15 },
        },
      ],
    )
    const preview = await request
      .get(`${path}/runs/${runId}/${fixture.promptVersionId}/thresholds`)
      .expect(200)
    expect(preview.body.suggestion).toEqual({ lower: 0.1501, upper: 0.9499 })

    await request.delete(path).expect(200)
    const archivedApply = await request
      .post(`${path}/runs/${runId}/${fixture.promptVersionId}/thresholds`)
      .send({ candidateId: fixture.topicCandidateId })
      .expect(403)
    expect(archivedApply.body.message).toBe('Administrator required')
  })

  it('calibrates a newly promoted draft candidate before any threshold revision exists', async () => {
    const { user, request, fixture, setId, path } = await setupSuite()
    const draftId = await createEvalPrompt(fixture.classifierId, 'openai')
    const onlyCandidate = [{ key: fixture.topicCandidateId, title: 'Topic', body: 'Topic?' }]
    await createCases(request, path, [
      {
        title: 'Match body',
        candidates: onlyCandidate,
        expectedLabels: [fixture.topicCandidateId],
      },
      { title: 'Miss body', candidates: onlyCandidate, expectedLabels: [] },
    ])
    const jobId = await requestEvalRun(user.id, {
      evalSetId: setId,
      promptVersionIds: [draftId],
      attempts: 3,
    })
    const usage = {
      inputTokens: 100,
      outputTokens: 20,
      cacheReadTokens: 0,
      cacheWrite5mTokens: 0,
      cacheWrite1hTokens: 0,
      reasoningOutputTokens: 0,
    }
    await processEvalJob(jobId, {
      checkCap: async () => null,
      decide: async (_model, req) => ({
        result: {
          provider: 'openai',
          transport: 'direct',
          model: 'gpt-6-luna',
          responseId: randomUUID(),
          serviceTier: 'default',
          usage,
          output: {
            scores: [
              {
                key: fixture.topicCandidateId,
                probability: req.state.includes('Match body') ? 0.95 : 0.15,
              },
            ],
          },
        },
      }),
    })
    await request.post(`${path}/runs/${jobId}/${draftId}/promote`).expect(200)
    const thresholdsUrl = `${path}/runs/${jobId}/${draftId}/thresholds`
    const preview = await request
      .get(thresholdsUrl)
      .query({ candidateId: fixture.topicCandidateId })
      .expect(200)
    expect(preview.body.suggestion).toEqual({ lower: 0.1501, upper: 0.9499 })
    const applied = await request
      .post(thresholdsUrl)
      .send({ candidateId: fixture.topicCandidateId })
      .expect(200)
    expect(applied.body).toMatchObject({
      outcome: 'changed',
      threshold: { effective_lower_threshold: 0.1501, effective_upper_threshold: 0.9499 },
    })
    const unrelatedId = randomUUID()
    await request.get(thresholdsUrl).query({ candidateId: unrelatedId }).expect(409)
    await request.post(thresholdsUrl).send({ candidateId: unrelatedId }).expect(409)
  })
})
