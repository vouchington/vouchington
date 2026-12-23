import { loadTestEvalActor } from '@voucha/test-helpers/entities/eval-actor'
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

describe('topic publication recovery', () => {
  it('preserves the completed grade after another worker fences publication', async () => {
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
    } = await listEvalCases(await loadTestEvalActor(id), evalSetId)
    const { id: caseId, expected_labels: topic_ids } = first!
    const jobId = await requestEvalRun(await loadTestEvalActor(id), {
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
    const completed = (await scoreAgentTopics(job, prompt!, planned, { toolTurn }))!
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
    } = await listEvalRuns(await loadTestEvalActor(id), evalSetId)
    const { results } = await listEvalAttempts(await loadTestEvalActor(id), {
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
