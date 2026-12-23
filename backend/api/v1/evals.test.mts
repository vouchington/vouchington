import { loadTestEvalActor } from '@voucha/test-helpers/entities/eval-actor'
import { randomUUID } from 'node:crypto'
import { describe, it, expect, onTestFinished } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import { createTestUser } from '@voucha/test-helpers'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { paginationConfig } from '@services/pagination'
import { evalConfig } from '@services/evals/config'
import { createEvalSet, recordEvalRun } from '@services/evals'
import { promoteEvalPrompt } from '@services/eval-runner'
import { beforePostgresTransactionQueryForTest } from '@voucha/test-helpers/injected-postgres-transactions'
import { createClassifierFixture } from '../../test-helpers/data-stores/psql/classifiers.mts'
import {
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

async function completedRun(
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
    await loadTestEvalActor(userId),
    {
      eval_set_id: evalSetId,
      is_complete_suite: true,
      planned_cases: caseIds.map(id => ({
        id,
        expected_labels: ['yes'],
        priority: 'high',
        required: true,
      })),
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
  it('reports the disabled admin scope to administrators and hides existing sets uniformly', async () => {
    await evalConfig.waitForInitialization()
    const admin = await createTestUser({ administrator: true })
    onTestFinished(overrideDynamicConfigFieldsForTest(evalConfig, { global_enabled: true }))
    const fixture = await createClassifierFixture()
    const setId = await createEvalSet(admin, {
      classifierId: fixture.classifierId,
      communityId: null,
      graderKind: 'classifier',
    })
    onTestFinished(overrideDynamicConfigFieldsForTest(evalConfig, { global_enabled: false }))
    const request = createRequest()
    await request.authenticateAs(admin)
    const listed = await request.get('/api/v1/evals').expect(200)
    expect(listed.body).toMatchObject({ enabled: false, results: [], administrator: true })
    const nonAdmin = createRequest()
    await nonAdmin.authenticateAs(await createTestUser())
    await nonAdmin.get('/api/v1/evals').expect(403)
    const missing = await request.get(`/api/v1/evals/${randomUUID()}/cases`).expect(404)
    const existing = await request.get(`/api/v1/evals/${setId}/cases`).expect(404)
    expect(existing.body.message).toBe('Eval set unavailable')
    expect(existing.body.message).toBe(missing.body.message)
  })
  it('requires a second factor in the session for the administrator scope', async () => {
    await evalConfig.waitForInitialization()
    onTestFinished(overrideDynamicConfigFieldsForTest(evalConfig, { global_enabled: true }))
    const admin = await createTestUser({ administrator: true })
    const withoutMfa = createRequest()
    await withoutMfa.authenticateAsRaw(admin)
    const plain = createRequest()
    await plain.authenticateAsRaw(await createTestUser())
    const denied = await withoutMfa.get('/api/v1/evals').expect(403)
    expect(denied.body.message).toBe((await plain.get('/api/v1/evals').expect(403)).body.message)
    await withoutMfa.post('/api/v1/evals').send({ classifier: 'tagging' }).expect(403)
    const withMfa = createRequest()
    await withMfa.authenticateAsMfa(admin)
    await withMfa.get('/api/v1/evals').expect(200)
  })
  it('pages prompt versions by descending ID within the requested set', async () => {
    onTestFinished(overrideDynamicConfigFieldsForTest(evalConfig, { global_enabled: true }))
    onTestFinished(overrideDynamicConfigFieldsForTest(paginationConfig, { default_limit: 1 }))
    const user = await createTestUser({ administrator: true })
    const request = createRequest()
    await request.authenticateAs(user)
    const fixture = await createClassifierFixture()
    await fixture.activateClassifierConfigurations()
    const setId = await createEvalSet(user, {
      classifierId: fixture.classifierId,
      communityId: null,
      graderKind: 'classifier',
    })
    const older = await createEvalPrompt(fixture.classifierId, 'openai')
    const newer = await createEvalPrompt(fixture.classifierId, 'gemini')
    const page = async (versionBefore?: string) =>
      (await request.get('/api/v1/evals').query({ setId, versionBefore }).expect(200)).body
        .results[0]
    expect(await page()).toMatchObject({
      versions: [{ id: newer, provider: 'gemini' }],
      versions_next_cursor: newer,
    })
    const exact = await request.get('/api/v1/evals').query({ setId, versionId: older }).expect(200)
    expect(exact.body.results[0].versions).toMatchObject([{ id: older }])
    expect(await page(newer)).toMatchObject({
      versions: [{ id: older, provider: 'openai' }],
      versions_next_cursor: null,
    })
  })
  it('scores a recorded pilot, calibrates only its own arm and retains archived evidence', async () => {
    await evalConfig.waitForInitialization()
    onTestFinished(overrideDynamicConfigFieldsForTest(evalConfig, { global_enabled: true }))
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
    const unboundGet = await request
      .get(`${detail}/${promptVersionId}/thresholds`)
      .query({ candidateId: topicCandidateId })
      .expect(409)
    expect(unboundGet.body.message).toBe('Threshold unavailable for this candidate and prompt')
    const unboundPost = await request
      .post(`${detail}/${promptVersionId}/thresholds`)
      .send({ candidateId: topicCandidateId })
      .expect(409)
    expect(unboundPost.body.message).toBe('Threshold unavailable for this candidate and prompt')
    await request.patch(path).send({ floor: 0.8 }).expect(200)
    await request.delete(path).expect(200)
    const other = createRequest()
    await other.authenticateAs(await createTestUser())
    await other.get(detail).expect(404)
  })
  it('maps concurrent promotion conflict (23505) to 409 and promotes cleanly afterwards', async () => {
    await evalConfig.waitForInitialization()
    onTestFinished(overrideDynamicConfigFieldsForTest(evalConfig, { global_enabled: true }))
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
        await promoteEvalPrompt(user, setId, runId, draftB)
      },
    )
    onTestFinished(restore)
    await expect(promoteEvalPrompt(user, setId, runId, draftA)).rejects.toMatchObject({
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
})
