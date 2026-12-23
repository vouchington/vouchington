import { loadTestEvalActor } from '@voucha/test-helpers/entities/eval-actor'
import { refreshDailyAiCostTotalMicrounits } from '@services/ai-usage/daily-total'
import { removeEvalSet } from '@voucha/test-helpers/data-stores/psql/eval-runs'
import { claimEvalJob } from '@services/evals/job-store'
import { makeEvalDue } from '@voucha/test-helpers/data-stores/psql/eval-runner'
import { moderatorEvalsConfig } from '@services/evals/moderator-evals-config'
import { removePersonalKey, savePersonalKey } from '@services/evals/provider-keys'
import { spendCapConfig } from '@services/ai-usage/spend-cap-config'
import { ModelProviderError } from '@vouchington/ai/providers'
import { randomUUID, randomBytes } from 'node:crypto'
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
    onTestFinished(overrideDynamicConfigFieldsForTest(evalConfig, { global_enabled: true }))
    onTestFinished(
      overrideDynamicConfigFieldsForTest(autotaggerPaidLimitsConfig, { agent_max_turns: 2 }),
    )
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
    const { promptVersionId } = await getActiveAgentPrompt('autotagger-agent')
    const { results: cases } = await listEvalCases(await loadTestEvalActor(id), evalSetId)
    const { id: caseId, expected_labels: topic_ids } = cases[0]!
    async function pilot(
      turns: (ReturnType<typeof makeToolTurnResult> | Error)[],
      byoKeyId?: string,
    ) {
      const toolTurn = vi.fn<NonNullable<Dependencies['toolTurn']>>()
      for (const turn of turns) {
        if (turn instanceof Error) toolTurn.mockRejectedValueOnce(turn)
        else toolTurn.mockResolvedValueOnce(turn)
      }
      const job = await requestEvalRun(await loadTestEvalActor(id), {
        evalSetId,
        promptVersionIds: [promptVersionId],
        pilotCaseId: caseId,
        byoKeyId,
      })
      await processEvalJob(job, { toolTurn })
      expect(toolTurn).toHaveBeenCalledTimes(turns.length)
      const {
        results: [run],
      } = await listEvalRuns(await loadTestEvalActor(id), evalSetId)
      const {
        results: [attempt],
      } = await listEvalAttempts(await loadTestEvalActor(id), {
        evalSetId,
        caseId,
        runId: run!.id,
        promptVersionId,
      })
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

    const billed = await pilot([
      new ModelProviderError('invalid-response', 'unusable', {
        retryClass: 'permanent',
        billedResponse: submit,
      }),
    ])
    expect(billed.attempt).toMatchObject({
      error_kind: 'invalid_output',
      cost_microunits: direct.attempt.cost_microunits,
    })
    await refreshDailyAiCostTotalMicrounits()
    const restore = overrideDynamicConfigFieldsForTest(spendCapConfig, {
      enabled: true,
      daily_cap_microunits: 0,
    })
    try {
      expect((await pilot([])).attempt.error_kind).toBe('spend_cap')
    } finally {
      restore()
    }
    onTestFinished(overrideDynamicConfigFieldsForTest(moderatorEvalsConfig, { enabled: true }))
    onTestFinished(() => {
      vi.unstubAllEnvs()
    })
    vi.stubEnv(
      'VOUCHA_STORED_SECRET_ENCRYPTION_KEYS',
      `test:base64url:${randomBytes(32).toString('base64url')}`,
    )
    const key = randomBytes(32).toString('hex')
    const saved = await savePersonalKey(id, 'anthropic', key, async () => true)
    const personal = await pilot([submit], saved.id)
    expect(personal.toolTurn.mock.calls[0]?.[2]?.apiKey).toBe(key)
    const revoked = await requestEvalRun(await loadTestEvalActor(id), {
      evalSetId,
      promptVersionIds: [promptVersionId],
      pilotCaseId: caseId,
      byoKeyId: saved.id,
    })
    const revoke = vi.fn<NonNullable<Dependencies['toolTurn']>>(async () => {
      await removePersonalKey(id, saved.id)
      return search('lounge')
    })
    await processEvalJob(revoked, { toolTurn: revoke })
    expect(revoke).toHaveBeenCalledTimes(1)
    const {
      results: [cancelled],
    } = await listEvalRuns(await loadTestEvalActor(id), evalSetId)
    expect(cancelled).toMatchObject({
      status: 'cancelled',
      agent_cost_microunits: direct.attempt.cost_microunits,
    })
    const cancelledAttempts = await listEvalAttempts(await loadTestEvalActor(id), {
      evalSetId,
      caseId,
      runId: cancelled!.id,
      promptVersionId,
    })
    expect(cancelledAttempts.results).toMatchObject([
      { error_kind: 'cancelled', cost_microunits: direct.attempt.cost_microunits },
    ])
    const full = await requestEvalRun(await loadTestEvalActor(id), {
      evalSetId,
      promptVersionIds: [promptVersionId],
      attempts: 3,
    })
    const toolTurn = vi.fn<NonNullable<Dependencies['toolTurn']>>().mockResolvedValue(submit)
    await processEvalJob(full, { toolTurn })
    await makeEvalDue(full)
    await processEvalJob(full, { toolTurn })
    await makeEvalDue(full)
    const progress = (await claimEvalJob(full))!.progress
    expect(progress.attempts.map(a => a.attempt_number)).toEqual([1, 2])
    expect(toolTurn).toHaveBeenCalledTimes(2)
  })
})
