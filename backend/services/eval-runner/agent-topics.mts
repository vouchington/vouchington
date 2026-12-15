import assert from 'http-assert'
import { moderatorEvalsEnabled } from '@services/evals/moderator-evals-config'
import { runAutotaggerAgentLoop } from '@agents/autotagger/agent-loop'
import { buildAutotaggerAgentTools } from '@agents/autotagger/agent-tools'
import { generateToolTurn } from '@modules/model-providers/tool-turn'
import { MODEL_PRICES } from '@modules/model-providers/pricing-table'
import { getUsageCostMicrounits } from '@vouchington/ai/usage'
import type { BilledModelResponse } from '@vouchington/ai/providers'
import { getAutotaggerPaidLimitsFields } from '@services/autotagger/limits-config'
import { assertDailySpendCapNotBreached } from '@services/ai-usage/spend-cap-guard'
import { assertGeminiEnabled } from '@services/ai-usage/gemini-rollout'
import { getEvalConfig } from '@services/evals/config'
import { claimPersonalCall } from '@services/evals/provider-keys'
import { checkpointEvalJob, type EvalJob } from '@services/evals/job-store'
import type { Attempt } from '@services/evals/run-types'
import type { Prompt } from '@services/evals/admission-classifiers'
import type { Dependencies } from './dispatch.mts'
import { reportFailure } from './failures.mts'
import { evalPilotFailure } from './execution.mts'
import { checkpointPaidAttempt } from './usage.mts'
import { advanceRound, type loadCases, checkpointImmediateStep } from './history.mts'
import type { planRequests } from './rounds.mts'
import { gradeTopics, prepareTopicInput } from './topics.mts'

class Stopped extends Error {}
class LostClaim extends Error {}

// One bounded conversation per claim. A worker lost mid-conversation leaves an
// interrupted attempt with its accrued charges and never repeats a paid turn.
async function scoreAgentTopics(
  job: EvalJob,
  prompt: Prompt,
  planned: ReturnType<typeof planRequests>,
  deps: Dependencies,
) {
  const p = job.progress
  const arm = p.arms[p.armIndex]!
  const { provider, model } = arm
  if (provider === 'typesafe') throw new TypeError('Unsupported topic model')
  const observed = new Set<string>()
  for (const a of p.attempts)
    if (a.prompt_version_id === prompt.id) observed.add(`${a.eval_case_id}_${a.attempt_number}`)
  const remaining = planned.filter(a => !observed.has(a.id))
  const next = remaining[0]
  if (!next) return { ...job, progress: { ...p, phase: 'ready' as const } }
  const { snapshot, ordinal } = next
  const { input } = await prepareTopicInput(prompt.prompt, snapshot)
  const topics = snapshot.candidate_snapshot.map(c => ({
    id: c.key,
    name: c.title,
    slug: c.syntheticTopicSlug ?? c.key,
  }))
  const ids = topics.map(t => t.id)
  const limits = getAutotaggerPaidLimitsFields()
  const signal = AbortSignal.timeout(p.pilot ? getEvalConfig().pilotTimeoutSeconds * 1000 : 30000)
  let attempt: Attempt = {
    prompt_version_id: prompt.id,
    eval_case_id: snapshot.id,
    attempt_number: ordinal,
    passed: null,
    error_kind: 'provider',
    raw_output: null,
    candidate_scores: {},
    grader_detail: { end: 'interrupted' },
    cost_microunits: 0,
  }
  function withAttempt(phase: 'ready' | 'submitting'): EvalJob {
    return { ...job, progress: { ...p, phase, attempts: [...p.attempts, attempt] } }
  }
  let unpriced = false
  let invalidSubmissions = 0
  async function charge(bill: BilledModelResponse) {
    const { transport, serviceTier, usage } = bill
    const cost = getUsageCostMicrounits(bill, MODEL_PRICES)

    unpriced ||= cost === null
    attempt = {
      ...attempt,
      cost_microunits: attempt.cost_microunits + (cost ?? 0),
      grader_detail: { end: 'interrupted', unpriced },
    }
    const pendingUsage = [
      {
        provider: bill.provider,
        model: bill.model,
        transport,
        serviceTier,
        usage,
        receivedAt: new Date().toISOString(),
      },
    ]
    if (
      !(await checkpointPaidAttempt(
        { ...job, progress: { ...withAttempt('submitting').progress, pendingUsage } },
        'synchronous',
        deps.recordUsage,
      ))
    )
      throw new LostClaim()
  }
  try {
    const result = await runAutotaggerAgentLoop({
      input,
      prompt: prompt.prompt,
      promptVersionId: prompt.id,
      candidateIds: ids,
      tools: buildAutotaggerAgentTools(ids),
      signal,
      safetyIdentifier: job.requested_by_id,
      bounds: {
        maxTurns: limits.agent_max_turns,
        maxToolCalls: limits.agent_max_tool_calls,
        maxOutputTokens: limits.agent_max_output_tokens,
      },
      search: async query =>
        topics
          .filter(
            t =>
              t.name.toLowerCase().includes(query.toLowerCase()) ||
              t.slug.includes(query.toLowerCase()),
          )
          .slice(0, 5),
      onInvalidSubmission: () => {
        invalidSubmissions++
      },
      callTurn: async request => {
        let key: string | undefined
        if (p.keyId !== null) {
          assert(moderatorEvalsEnabled(), 404, 'Personal eval keys unavailable')
          key = await claimPersonalCall(withAttempt('submitting'), p.keyId, provider)
          if (key === undefined) throw new LostClaim()
        } else {
          if (await (deps.checkCap ?? assertDailySpendCapNotBreached)('eval')) {
            attempt = {
              ...attempt,
              passed: null,
              error_kind: 'spend_cap',
              grader_detail: { unpriced },
            }
            throw new Stopped()
          }
          if (provider === 'gemini') await assertGeminiEnabled()
          if (!(await checkpointEvalJob(withAttempt('submitting'), 600))) throw new LostClaim()
        }
        let response
        try {
          signal.throwIfAborted()
          response = await (deps.toolTurn ?? generateToolTurn)({ provider, model }, request, {
            signal,
            ...(provider === 'gemini' ? { geminiApiKey: key } : { apiKey: key }),
          })
        } catch (err) {
          const failure = evalPilotFailure(err, signal)
          if ('error' in failure) {
            if (failure.billed) await charge(failure.billed)
            attempt = {
              ...attempt,
              passed: null,
              error_kind: failure.error,
              grader_detail: {
                ...reportFailure(job, p.keyId === null ? 'agent' : 'personal', err),
                unpriced,
              },
            }
          }
          throw new Stopped()
        }
        await charge(response)
        return response
      },
    })
    const raw_output = { topic_ids: result.topicIds }
    const { passed, detail } = gradeTopics(snapshot, raw_output)
    attempt = {
      ...attempt,
      passed: result.end === 'submitted' && passed,
      error_kind: null,
      raw_output: result.end === 'submitted' ? raw_output : null,
      grader_detail: {
        ...detail,
        end: result.end,
        turns: result.turns,
        toolCalls: result.toolCalls,
        invalidSubmissions,
        unpriced,
      },
    }
  } catch (err) {
    if (err instanceof LostClaim) return
    if (signal.aborted && err === signal.reason)
      attempt = { ...attempt, passed: null, error_kind: 'timeout' }
    else if (!(err instanceof Stopped)) throw err
  }
  const saved = withAttempt('ready')
  if (remaining.length === 1) return saved
  await checkpointImmediateStep(saved, true)
  return undefined
}

export async function handleAgentTopics(
  job: EvalJob,
  prompt: Prompt,
  cases: Awaited<ReturnType<typeof loadCases>>,
  planned: ReturnType<typeof planRequests>,
  deps: Dependencies,
) {
  if (
    !cases.some(
      c =>
        c.grader_kind === 'topics' && c.candidate_snapshot.some(topic => topic.syntheticTopicSlug),
    )
  )
    return false
  const completed = await scoreAgentTopics(job, prompt, planned, deps)
  if (completed) await advanceRound(completed, cases)
  return true
}
