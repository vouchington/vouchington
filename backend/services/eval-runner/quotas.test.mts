import { loadTestEvalActor } from '@voucha/test-helpers/entities/eval-actor'
import { listEvalSets } from '@services/evals/management'
import { claimEvalJob } from '@services/evals/job-store'
import { geminiConfig } from '@services/ai-usage/gemini-config'
import type { assertDailySpendCapNotBreached } from '@services/ai-usage/spend-cap-guard'
import type { StructuredDecisionFetch } from '@modules/structured-decisions'
import { makeStructuredDecisionResponse } from '@voucha/test-helpers/structured-decisions-fixtures'
import { findAiUsageRecordForCommunity } from '@voucha/test-helpers/entities/ai-usage'
import { describe, expect, it, onTestFinished, vi } from 'vitest'
import {
  createTestUser,
  createTestMembership,
  insertTestCommunity,
  insertTestCommunityMember,
} from '@voucha/test-helpers'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { response } from '@voucha/test-helpers/entities/eval-worker'
import { moderatorEvalsConfig } from '@services/evals/moderator-evals-config'
import { addEvalCase, listEvalRuns } from '@services/evals'
import { createEvalSet } from '@services/evals/sets'
import { listEvalCases } from '@services/evals/case-reads'
import { claimCommunityClassifierSlot } from '../classifiers/community-slots.mts'
import { createClassifierCommunityPromptFixture } from '../../test-helpers/data-stores/psql/classifiers.mts'
import { createEvalPrompt } from '../../test-helpers/data-stores/psql/eval-runner.mts'
import { removeEvalSet } from '../../test-helpers/data-stores/psql/eval-runs.mts'
import { runEvalDecision } from './decisions.mts'
import { requestEvalRun, processEvalJob } from './index.mts'

describe('community eval quota', () => {
  async function setup(provider: 'anthropic' | 'gemini' | 'openai' = 'openai') {
    onTestFinished(overrideDynamicConfigFieldsForTest(moderatorEvalsConfig, { enabled: true }))
    const { id } = await createTestUser()
    await createTestMembership({ user_id: id })
    const { id: communityId } = await insertTestCommunity({ createdById: id })
    await insertTestCommunityMember({ userId: id, communityId, role: 'owner' })
    const fixture = await createClassifierCommunityPromptFixture()
    await fixture.activateCommunityPromptConfiguration()
    const evalSetId = await createEvalSet(await loadTestEvalActor(id), {
      communityId,
      classifierId: fixture.communityPromptClassifierId,
      graderKind: 'classifier',
    })
    onTestFinished(async () => {
      await removeEvalSet(evalSetId)
    })
    const enqueue = vi.fn<(id: string) => Promise<void>>(async () => {})
    const input = {
      evalSetId,
      source: { kind: 'custom' as const, title: 'Topic', body: 'Text' },
      expectedLabels: ['a'],
      priority: 'medium' as const,
      required: true,
      candidates: [{ key: 'a', title: 'Topic', body: 'Text' }],
    }
    const add = async (pilotPromptVersionId?: string) =>
      addEvalCase(await loadTestEvalActor(id), { ...input, pilotPromptVersionId }, enqueue)
    const request = {
      evalSetId,
      promptVersionIds: [await createEvalPrompt(fixture.communityPromptClassifierId, provider)],
    }
    const claim = () => claimCommunityClassifierSlot(id, communityId)
    return { communityId, id, claim, add, enqueue, request }
  }

  it('lists and pins a non-active version for the automatic moderator pilot', async () => {
    const { id, claim, communityId, request, add, enqueue } = await setup()
    expect(await claim()).toBe('ok')
    const sets = await listEvalSets(await loadTestEvalActor(id), communityId)
    const suite = sets.results.find(row => row.id === request.evalSetId)!
    const draft = request.promptVersionIds[0]!
    expect(suite.prompt_id).not.toBe(draft)
    expect(suite.versions.find(v => v.id === draft)?.platform_eligible).toBe(true)
    await add(draft)
    const job = await claimEvalJob(enqueue.mock.calls[0]![0])
    expect(job?.progress.arms.map(arm => arm.prompt_version_id)).toEqual([draft])
  })
  it('rolls back moderator case creation when the slot gate is disabled', async () => {
    const { id, claim, add, enqueue, request } = await setup()
    expect(await claim()).toBe('ok')
    onTestFinished(overrideDynamicConfigFieldsForTest(moderatorEvalsConfig, { enabled: false }))
    await expect(add()).rejects.toMatchObject({ status: 404 })
    onTestFinished(overrideDynamicConfigFieldsForTest(moderatorEvalsConfig, { enabled: true }))
    expect((await listEvalCases(await loadTestEvalActor(id), request.evalSetId)).results).toEqual(
      [],
    )
    expect(enqueue).not.toHaveBeenCalled()
  })

  it('reserves a pilot with each new case and refuses a second pilot on the same case', async () => {
    const { id, claim, add, enqueue, request } = await setup()
    await expect(add()).rejects.toMatchObject({ status: 403, code: 'EVAL_SLOT_REQUIRED' })
    expect(await claim()).toBe('ok')
    const pilotCaseId = await add()
    expect(await add()).not.toBe(pilotCaseId)
    expect(enqueue).toHaveBeenCalledTimes(2)
    const decide = vi.fn<typeof runEvalDecision>(async () => ({ result: response('openai') }))
    await processEvalJob(enqueue.mock.calls[0]![0], { checkCap: async () => null, decide })
    expect(decide).toHaveBeenCalledTimes(1)
    await expect(
      requestEvalRun(await loadTestEvalActor(id), { ...request, pilotCaseId }, enqueue),
    ).rejects.toMatchObject({
      status: 429,
      code: 'EVAL_QUOTA_EXHAUSTED',
      details: { scope: 'case', limit: 1, bring_your_own_key: true },
    })
  })

  it('releases a failed pilot without releasing a different case', async () => {
    const { id, claim, add, enqueue, request } = await setup()
    expect(await claim()).toBe('ok')
    const pilotCaseId = await add()
    const other = await add()
    const availability = async () =>
      (await listEvalCases(await loadTestEvalActor(id), request.evalSetId)).results.map(c => [
        c.id,
        c.pilot_available,
      ])
    expect(await availability()).toEqual([
      [other, false],
      [pilotCaseId, false],
    ])
    await processEvalJob(enqueue.mock.calls[0]![0], {
      checkCap: async () => null,
      decide: async () => ({ error: 'provider' }),
    })
    expect(await availability()).toEqual([
      [other, false],
      [pilotCaseId, true],
    ])
    await expect(
      requestEvalRun(await loadTestEvalActor(id), { ...request, pilotCaseId }, enqueue),
    ).resolves.toEqual(expect.any(String))
    await expect(
      requestEvalRun(await loadTestEvalActor(id), { ...request, pilotCaseId: other }, enqueue),
    ).rejects.toMatchObject({ code: 'EVAL_QUOTA_EXHAUSTED' })
  })

  it('admits one concurrent run, refunds a provider failure and retains a successful charge', async () => {
    const { id, claim, add, enqueue, request } = await setup()
    expect(await claim()).toBe('ok')
    await add()
    await add()
    const run = async (actor = id) =>
      requestEvalRun(await loadTestEvalActor(actor), { ...request, attempts: 3 }, enqueue)
    const exhausted = {
      status: 429,
      code: 'EVAL_QUOTA_EXHAUSTED',
      details: { scope: 'community', limit: 1 },
    }
    const outcomes = await Promise.allSettled([run(), run()])
    expect(outcomes.filter(o => o.status === 'rejected')).toMatchObject([{ reason: exhausted }])
    const accepted = outcomes.find(o => o.status === 'fulfilled')!
    const checkCap = async () => null
    await processEvalJob(accepted.value, { checkCap, decide: async () => ({ error: 'provider' }) })
    const retry = await run()
    const decide = vi.fn<typeof runEvalDecision>(async () => ({ result: response('openai') }))
    await processEvalJob(retry, { checkCap, decide })
    expect(decide).toHaveBeenCalledTimes(6)
    const history = await listEvalRuns(await loadTestEvalActor(id), request.evalSetId)
    expect(history.results.map(r => r.status)).toEqual(['completed', 'failed'])
    expect(history.results[0]!.is_complete_suite).toBe(true)
    await expect(run()).rejects.toMatchObject(exhausted)
    const admin = await createTestUser({ administrator: true })
    // Set-scoped calls deny unauthorized viewers with 404 so callers cannot probe whether a set exists.
    await expect(run(admin.id)).rejects.toMatchObject({ status: 404 })
  })

  it('admits a full OpenAI Decisions suite synchronously under the community quota and spend cap', async () => {
    const { id, claim, add, enqueue, request } = await setup('openai')
    expect(await claim()).toBe('ok')
    await add()
    const run = async () =>
      requestEvalRun(await loadTestEvalActor(id), { ...request, attempts: 3 }, enqueue)
    const job = await run()
    expect(enqueue).toHaveBeenLastCalledWith(job)
    const checkCap = vi.fn<typeof assertDailySpendCapNotBreached>(async () => null)
    const decide = vi.fn<typeof runEvalDecision>(async () => ({ result: response('openai') }))
    await processEvalJob(job, { checkCap, decide })
    expect(checkCap).toHaveBeenCalled()
    expect(decide).toHaveBeenCalledTimes(3)
    const { results } = await listEvalRuns(await loadTestEvalActor(id), request.evalSetId)
    expect(results).toMatchObject([{ status: 'completed', is_complete_suite: true }])
    expect(results[0]!.arms[0]!.provider_batch_ids).toHaveLength(0)
    await expect(run()).rejects.toMatchObject({ status: 429, code: 'EVAL_QUOTA_EXHAUSTED' })
  })

  it('bills one complete three-attempt Gemini Decisions run to the community', async () => {
    onTestFinished(overrideDynamicConfigFieldsForTest(geminiConfig, { enabled: true }))
    const { communityId, id, claim, add, enqueue, request } = await setup('gemini')
    expect(await claim()).toBe('ok')
    await add()
    const fetch = vi.fn<StructuredDecisionFetch>(async () =>
      makeStructuredDecisionResponse({
        answers: { a: { type: 'noul', noul: 0.9, confidence: 0.9 } },
        usage: { total_input_tokens: 1000 },
      }),
    )
    const job = await requestEvalRun(
      await loadTestEvalActor(id),
      { ...request, attempts: 3 },
      enqueue,
    )
    await processEvalJob(job, {
      checkCap: async () => null,
      decide: (model, req) => runEvalDecision(model, req, { apiKey: 'test-key', fetch }),
    })
    expect(fetch).toHaveBeenCalledTimes(3)
    expect(fetch.mock.calls.map(([url]) => url)).toEqual(
      Array(3).fill('https://generativelanguage.googleapis.com/v1beta/decisions'),
    )
    const { results } = await listEvalRuns(await loadTestEvalActor(id), request.evalSetId)
    expect(results).toMatchObject([{ status: 'completed', is_complete_suite: true }])
    expect(results[0]!.arms[0]!.provider_batch_ids).toHaveLength(0)
    expect(await findAiUsageRecordForCommunity(communityId, 'eval')).toMatchObject({
      community_id: communityId,
      model_provider: 'gemini',
      service_tier_id: 'gemini-api',
    })
  })
})
