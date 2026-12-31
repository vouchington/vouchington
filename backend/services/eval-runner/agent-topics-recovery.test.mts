import { geminiConfig } from '@services/ai-usage/gemini-config'
import { sentryCaptureMessageMock } from '@voucha/test-helpers/vitest.setup.sentry-mock'
import { loadEvalJobActor } from '@services/evals/authorization'
import type { Dependencies } from './dispatch.mts'
import { randomUUID } from 'node:crypto'
import { describe, it, expect, onTestFinished, vi } from 'vitest'
import { removeEvalSet } from '@voucha/test-helpers/data-stores/psql/eval-runs'
import { makeEvalDue } from '@voucha/test-helpers/data-stores/psql/eval-runner'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { createTestUser } from '@voucha/test-helpers/entities/users'
import { makeToolTurnResult } from '@voucha/test-helpers/agents/model-call-result'
import { getActiveAgentPrompt } from '@services/classifiers/agent-prompt'
import { evalConfig } from '@services/evals/config'
import { claimEvalJob } from '@services/evals/job-store'
import { loadPrompts } from '@services/evals/admission-classifiers'
import { listEvalCases } from '@services/evals/case-reads'
import { listEvalAttempts, listEvalRuns } from '@services/evals'
import { seedGoldenEvals } from '@services/evals/seed-golden-evals'
import { processEvalJob, requestEvalRun } from './index.mts'
import { planRequests } from './rounds.mts'
import { loadCases, publish } from './history.mts'
import { scoreAgentTopics } from './agent-topics.mts'

async function prepareTopicPilot() {
  await evalConfig.waitForInitialization()
  onTestFinished(overrideDynamicConfigFieldsForTest(evalConfig, { global_enabled: true }))
  const { id } = await createTestUser({ administrator: true })
  const evalSetId = randomUUID()
  const sets = {
    'autotagger-agent': evalSetId,
    tagging: randomUUID(),
    'post-classifier': randomUUID(),
    'community-moderation': randomUUID(),
    'story-clustering': randomUUID(),
  }
  await seedGoldenEvals(sets)
  onTestFinished(async () => {
    await Promise.all(Object.values(sets).map(removeEvalSet))
  })
  const { promptVersionId, classifierId } = await getActiveAgentPrompt('autotagger-agent')
  const {
    results: [first],
  } = await listEvalCases(await loadEvalJobActor(id), evalSetId)
  const { id: caseId, expected_labels: topic_ids } = first!
  const jobId = await requestEvalRun(await loadEvalJobActor(id), {
    evalSetId,
    promptVersionIds: [promptVersionId],
    pilotCaseId: caseId,
  })
  const job = (await claimEvalJob(jobId))!
  const [prompt] = await loadPrompts(classifierId, [promptVersionId])
  const planned = planRequests(job.progress, await loadCases(job))
  const toolTurn = vi.fn<NonNullable<Dependencies['toolTurn']>>(async () =>
    makeToolTurnResult([{ name: 'submit_topics', input: { topic_ids } }]),
  )
  return {
    id,
    evalSetId,
    caseId,
    promptVersionId,
    topic_ids,
    jobId,
    job,
    prompt: prompt!,
    planned,
    toolTurn,
  }
}

describe('topic publication recovery', () => {
  it('alarms on a disabled platform Gemini client before dispatching a topic turn', async () => {
    const { job, prompt, planned, toolTurn } = await prepareTopicPilot()
    await geminiConfig.waitForInitialization()
    onTestFinished(overrideDynamicConfigFieldsForTest(geminiConfig, { enabled: false }))
    const arm = { ...job.progress.arms[0]!, provider: 'gemini' as const, model: 'gemini-3.5-flash' }
    const geminiJob = { ...job, progress: { ...job.progress, arms: [arm] } }
    sentryCaptureMessageMock.mockClear()
    await expect(
      scoreAgentTopics(geminiJob, prompt, planned, { toolTurn, checkCap: async () => null }),
    ).rejects.toMatchObject({ code: 'client-unavailable' })
    expect(toolTurn).not.toHaveBeenCalled()
    expect(sentryCaptureMessageMock).toHaveBeenCalledWith(
      'model_provider_alarm',
      expect.objectContaining({
        fingerprint: ['model_provider_alarm', 'client-unavailable', 'gemini'],
        extra: expect.objectContaining({ service: 'eval' }),
      }),
    )
  })

  it('preserves the completed grade after another worker fences publication', async () => {
    const {
      id,
      evalSetId,
      caseId,
      promptVersionId,
      topic_ids,
      jobId,
      job,
      prompt,
      planned,
      toolTurn,
    } = await prepareTopicPilot()
    const completed = (await scoreAgentTopics(job, prompt, planned, { toolTurn }))!
    const cost = completed.progress.attempts[0]!.cost_microunits
    expect(cost).toBeGreaterThan(0)
    await makeEvalDue(jobId)
    await claimEvalJob(jobId)
    await expect(publish(completed)).rejects.toMatchObject({ status: 409 })
    await makeEvalDue(jobId)
    await processEvalJob(jobId, { toolTurn })
    expect(toolTurn).toHaveBeenCalledTimes(1)
    const {
      results: [run],
    } = await listEvalRuns(await loadEvalJobActor(id), evalSetId)
    const { results } = await listEvalAttempts(await loadEvalJobActor(id), {
      evalSetId,
      caseId,
      runId: run!.id,
      promptVersionId,
    })
    expect(results).toMatchObject([
      { passed: true, raw_output: { topic_ids }, cost_microunits: String(cost) },
    ])
  })
})
