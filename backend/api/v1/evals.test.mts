import { randomUUID } from 'node:crypto'
import { describe, it, expect, onTestFinished } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import { createTestTopic, createTestUser } from '@voucha/test-helpers'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { evalConfig } from '@services/evals/config'
import { createEvalSet, recordEvalRun } from '@services/evals'
import { promoteEvalPrompt } from '@services/eval-runner'
import { beforePostgresTransactionQueryForTest } from '@voucha/test-helpers/injected-postgres-transactions'
import { createClassifierFixture } from '../../test-helpers/data-stores/psql/classifiers.mts'
import {
  addTopicCandidate,
  createEvalPrompt,
  retireEvalPrompt,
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
  }[] = [],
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

describe('eval management', () => {
  it('hides the disabled admin scope and existing sets uniformly', async () => {
    await evalConfig.waitForInitialization()
    const admin = await createTestUser({ administrator: true })
    onTestFinished(overrideDynamicConfigFieldsForTest(evalConfig, { admin_enabled: true }))
    const fixture = await createClassifierFixture()
    const setId = await createEvalSet(admin.id, {
      classifierId: fixture.classifierId,
      communityId: null,
      graderKind: 'classifier',
    })
    onTestFinished(overrideDynamicConfigFieldsForTest(evalConfig, { admin_enabled: false }))
    const request = createRequest()
    await request.authenticateAs(admin)
    await request.get('/api/v1/evals').expect(404)
    const missing = await request.get(`/api/v1/evals/${randomUUID()}/cases`).expect(404)
    const existing = await request.get(`/api/v1/evals/${setId}/cases`).expect(404)
    expect(existing.body.message).toBe('Eval set unavailable')
    expect(existing.body.message).toBe(missing.body.message)
  })
  it('scores a recorded pilot, calibrates only its own arm and retains archived evidence', async () => {
    await evalConfig.waitForInitialization()
    onTestFinished(overrideDynamicConfigFieldsForTest(evalConfig, { admin_enabled: true }))
    const user = await createTestUser({ administrator: true })
    const request = createRequest()
    await request.authenticateAs(user)
    const fixture = await createClassifierFixture()
    await fixture.activateClassifierConfigurations()
    const { classifierId, promptVersionId, topicCandidateId } = fixture
    const {
      body: { id: setId },
    } = await request.post('/api/v1/evals').send({ classifier: fixture.classifierSlug }).expect(200)
    await request
      .post(`/api/v1/evals/${classifierId}/runs`)
      .send({ promptVersionIds: [promptVersionId] })
      .expect(404)
    const sets = await request.get('/api/v1/evals').expect(200)
    expect(sets.body.results).toContainEqual(
      expect.objectContaining({ id: setId, prompt_id: promptVersionId }),
    )
    const path = `/api/v1/evals/${setId}`
    const {
      body: { id },
    } = await request
      .post(`${path}/cases`)
      .send({
        source: { kind: 'custom', title: 'Pilot', body: 'Example' },
        candidates: [],
        expectedLabels: ['yes'],
        priority: 'high',
        required: true,
      })
      .expect(200)
    await request
      .patch(`${path}/cases/${id}`)
      .send({ priority: 'low', required: false })
      .expect(200)
    expect((await request.get(`${path}/cases`).expect(200)).body.results[0]).toMatchObject({
      priority: 'low',
    })
    await request.patch(`${path}/cases/${id}`).send({ priority: 'medium' }).expect(200)
    expect((await request.get(`${path}/cases`).expect(200)).body.results).toEqual([
      expect.objectContaining({ id, priority: 'medium', required: false }),
    ])
    const runId = await completedRun(
      user.id,
      setId,
      [id],
      [openAiArm(promptVersionId)],
      [
        {
          eval_case_id: id,
          prompt_version_id: promptVersionId,
          candidate_scores: { yes: 0.95, no: 0.05 },
        },
      ],
    )
    expect((await request.get(`${path}/runs`).expect(200)).body.page_info).toEqual({
      has_next_page: false,
      start_cursor: runId,
      end_cursor: null,
    })
    const detail = `${path}/runs/${runId}`
    expect((await request.get(detail).expect(200)).body.score).toMatchObject({
      pilot: true,
      verdict: 'met',
    })
    await request.delete(`${path}/cases/${id}`).expect(200)
    expect((await request.get(`${path}/cases`).expect(200)).body.results).toEqual([])
    expect(
      (await request.get(`${detail}/${promptVersionId}/thresholds`).expect(200)).body.suggestion,
    ).toEqual({ lower: 0.0501, upper: 0.9499 })
    await request.get(`${detail}/${classifierId}/thresholds`).expect(404)
    await request.post(`${detail}/${promptVersionId}/promote`).expect(409)
    const applied = await request
      .post(`${detail}/${promptVersionId}/thresholds`)
      .send({ candidateId: topicCandidateId })
      .expect(200)
    expect(applied.body.outcome).toBe('changed')
    await request.patch(path).send({ floor: 0.8 }).expect(200)
    await request.delete(path).expect(200)
    const other = createRequest()
    await other.authenticateAs(await createTestUser())
    await other.get(detail).expect(404)
  })
  it('maps concurrent promotion conflict (23505) to 409 and promotes cleanly afterwards', async () => {
    await evalConfig.waitForInitialization()
    onTestFinished(overrideDynamicConfigFieldsForTest(evalConfig, { admin_enabled: true }))
    const user = await createTestUser({ administrator: true })
    const request = createRequest()
    await request.authenticateAs(user)
    const fixture = await createClassifierFixture()
    await fixture.activateClassifierConfigurations()
    const draftA = await createEvalPrompt(fixture.classifierId)
    const draftB = await createEvalPrompt(fixture.classifierId)
    const setId = (
      await request.post('/api/v1/evals').send({ classifier: fixture.classifierSlug }).expect(200)
    ).body.id
    const path = `/api/v1/evals/${setId}`
    const caseId = (
      await request
        .post(`${path}/cases`)
        .send({
          source: { kind: 'custom', title: 'Race', body: 'Example' },
          candidates: [],
          expectedLabels: ['yes'],
          priority: 'high',
          required: true,
        })
        .expect(200)
    ).body.id
    const arm = (prompt_version_id: string) => ({
      ...openAiArm(prompt_version_id),
      provider: 'anthropic' as const,
    })
    const runId = await completedRun(user.id, setId, [caseId], [arm(draftA), arm(draftB)])
    await retireEvalPrompt(fixture.promptVersionId)
    const detail = `${path}/runs/${runId}`
    const restore = beforePostgresTransactionQueryForTest(
      '/* activateClassifierPromptVersion */',
      values => values[0] === draftA,
      async () => {
        await promoteEvalPrompt(user.id, setId, runId, draftB)
      },
    )
    onTestFinished(restore)
    await expect(promoteEvalPrompt(user.id, setId, runId, draftA)).rejects.toMatchObject({
      status: 409,
    })
    restore()
    expect((await request.get('/api/v1/evals').expect(200)).body.results).toContainEqual(
      expect.objectContaining({ id: setId, prompt_id: draftB }),
    )
    await request.post(`${detail}/${draftA}/promote`).expect(200)
    expect((await request.get('/api/v1/evals').expect(200)).body.results).toContainEqual(
      expect.objectContaining({ id: setId, prompt_id: draftA }),
    )
  })
  it('calibrates candidate-scoped bounds without pooling other candidates', async () => {
    await evalConfig.waitForInitialization()
    onTestFinished(overrideDynamicConfigFieldsForTest(evalConfig, { admin_enabled: true }))
    const user = await createTestUser({ administrator: true })
    const request = createRequest()
    await request.authenticateAs(user)
    const fixture = await createClassifierFixture()
    await fixture.activateClassifierConfigurations()
    const secondTopic = await createTestTopic({ user, name: `Scoped topic ${randomUUID()}` })
    const secondCandidateId = await addTopicCandidate(
      fixture.classifierId,
      secondTopic.id,
      fixture.promptVersionId,
    )
    const {
      body: { id: setId },
    } = await request.post('/api/v1/evals').send({ classifier: fixture.classifierSlug }).expect(200)
    const path = `/api/v1/evals/${setId}`
    const cases = [
      { title: 'C1', expectedLabels: [fixture.topicCandidateId], a: 0.95, b: 0.3 },
      { title: 'C2', expectedLabels: [secondCandidateId], a: 0.15, b: 0.85 },
    ]
    const candidates = [
      { key: fixture.topicCandidateId, title: 'A', body: 'A?' },
      { key: secondCandidateId, title: 'B', body: 'B?' },
    ]
    const ids: string[] = []
    for (const entry of cases) {
      const created = await request
        .post(`${path}/cases`)
        .send({
          source: { kind: 'custom', title: entry.title, body: entry.title },
          candidates,
          expectedLabels: entry.expectedLabels,
          priority: 'medium',
          required: false,
        })
        .expect(200)
      ids.push(created.body.id)
    }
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
            [secondCandidateId]: { candidate_id: secondCandidateId, ...bounds },
          },
        }),
      ],
      cases.map((entry, idx) => ({
        eval_case_id: ids[idx]!,
        prompt_version_id: fixture.promptVersionId,
        candidate_scores: { [fixture.topicCandidateId]: entry.a, [secondCandidateId]: entry.b },
      })),
    )
    const applied = await request
      .post(`${path}/runs/${runId}/${fixture.promptVersionId}/thresholds`)
      .send({ candidateId: fixture.topicCandidateId })
      .expect(200)
    expect(applied.body).toMatchObject({
      outcome: 'changed',
      threshold: { effective_lower_threshold: 0.1501, effective_upper_threshold: 0.9499 },
    })
    await request
      .post(`${path}/runs/${runId}/${fixture.promptVersionId}/thresholds`)
      .send({ candidateId: randomUUID() })
      .expect(409)
  })
})
