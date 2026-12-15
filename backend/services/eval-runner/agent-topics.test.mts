import { randomUUID } from 'node:crypto'
import { describe, expect, it, onTestFinished, vi } from 'vitest'
import { makeToolTurnResult } from '@voucha/test-helpers/agents/model-call-result'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { createTestUser } from '@voucha/test-helpers/entities/users'
import { autotaggerPaidLimitsConfig } from '@services/autotagger/limits-config'
import { getActiveAgentPrompt } from '@services/classifiers/agent-prompt'
import { evalConfig } from '@services/evals/config'
import { listEvalCases } from '@services/evals/case-reads'
import { listEvalRuns, listEvalAttempts } from '@services/evals'
import { seedGoldenEvals } from '@services/evals/seed-golden-evals'
import { processEvalJob, requestEvalRun } from './index.mts'
import type { Dependencies } from './dispatch.mts'

describe('seeded topic agent', () => {
  it('records submitted IDs, charges each turn and fails invalid or exhausted conversations', async () => {
    await Promise.all([
      evalConfig.waitForInitialization(),
      autotaggerPaidLimitsConfig.waitForInitialization(),
    ])
    onTestFinished(overrideDynamicConfigFieldsForTest(evalConfig, { admin_enabled: true }))
    onTestFinished(
      overrideDynamicConfigFieldsForTest(autotaggerPaidLimitsConfig, { agent_max_turns: 2 }),
    )
    const { id } = await createTestUser({ administrator: true })
    const evalSetId = randomUUID()
    await seedGoldenEvals({
      'autotagger-agent': evalSetId,
      tagging: randomUUID(),
      'post-classifier': randomUUID(),
    })
    const { promptVersionId } = await getActiveAgentPrompt('autotagger-agent')
    const { results: cases } = await listEvalCases(id, evalSetId)
    const { id: caseId, expected_labels: topic_ids } = cases[0]!
    async function pilot(turns: ReturnType<typeof makeToolTurnResult>[]) {
      const toolTurn = vi.fn<NonNullable<Dependencies['toolTurn']>>()
      for (const turn of turns) toolTurn.mockResolvedValueOnce(turn)
      const job = await requestEvalRun(id, {
        evalSetId,
        promptVersionIds: [promptVersionId],
        pilotCaseId: caseId,
      })
      await processEvalJob(job, { toolTurn })
      expect(toolTurn).toHaveBeenCalledTimes(turns.length)
      const {
        results: [run],
      } = await listEvalRuns(id, evalSetId)
      const {
        results: [attempt],
      } = await listEvalAttempts(id, { evalSetId, caseId, runId: run!.id, promptVersionId })
      return { attempt: attempt!, toolTurn }
    }
    const submit = makeToolTurnResult([{ name: 'submit_topics', input: { topic_ids } }])
    const search = (query: string) =>
      makeToolTurnResult([{ name: 'lookup_candidate_topics', input: { query } }])
    const direct = await pilot([submit])
    expect(direct.attempt).toMatchObject({
      passed: true,
      raw_output: { topic_ids },
      grader_detail: { end: 'submitted', turns: 1 },
    })
    expect(Number(direct.attempt.cost_microunits)).toBeGreaterThan(0)
    const searched = await pilot([search('lounge'), submit])
    expect(JSON.stringify(searched.toolTurn.mock.calls[1]![1].messages.at(-1))).toContain(
      'airport-lounges',
    )
    expect(searched.attempt).toMatchObject({
      passed: true,
      raw_output: { topic_ids },
      grader_detail: { toolCalls: 1, turns: 2 },
    })
    expect(Number(searched.attempt.cost_microunits)).toBe(
      2 * Number(direct.attempt.cost_microunits),
    )
    const invalid = makeToolTurnResult([
      { name: 'submit_topics', input: { topic_ids: ['unknown'] } },
    ])
    expect((await pilot([invalid, invalid])).attempt).toMatchObject({
      passed: false,
      grader_detail: { end: 'stalled', invalidSubmissions: 1 },
    })
    expect((await pilot([search('a'), search('b')])).attempt).toMatchObject({
      passed: false,
      grader_detail: { end: 'turns-exhausted' },
    })
  })
})
