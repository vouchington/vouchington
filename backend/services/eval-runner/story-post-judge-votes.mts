import type { JsonBatchResult } from '@modules/model-providers'
import type { EvalJudgeVote, PendingJudgeAttempt } from '@services/evals/judge-types'
import type { Attempt } from '@services/evals/run-types'
import type { reportFailure } from './report-failure.mts'
import {
  buildStoryPostGraderDetail,
  decideStoryPostJudgeVotes,
  evaluateJudgeVoteChecks,
  parseStoryPostJudgeVote,
  type StoryPostVoteDecision,
} from './story-post.mts'

export function finalizePendingAttempt(
  item: PendingJudgeAttempt,
  decision: Exclude<StoryPostVoteDecision, { status: 'continue' }>,
): Attempt {
  const detail = buildStoryPostGraderDetail(
    item.deterministic,
    {
      votes: item.votes,
      decision,
      cost_microunits: item.judgeCostMicrounits,
      unpriced: item.judgeUnpriced,
    },
    item.unpriced,
  )
  return {
    prompt_version_id: item.prompt_version_id,
    eval_case_id: item.eval_case_id,
    attempt_number: item.attempt_number,
    raw_output: item.raw_output,
    candidate_scores: {},
    grader_detail: detail,
    cost_microunits: item.cost_microunits,
    ...(decision.status === 'failed'
      ? { passed: null, error_kind: decision.error_kind }
      : { passed: decision.passed, error_kind: null }),
  }
}

export function finalizeCappedPending(pendingJudge: PendingJudgeAttempt[]): Attempt[] {
  return pendingJudge.map(item => {
    const votes: EvalJudgeVote[] = [
      ...item.votes,
      { vote: item.votes.length + 1, passed: null, error_kind: 'spend_cap' },
    ]
    const decision = decideStoryPostJudgeVotes(votes)
    return finalizePendingAttempt(
      { ...item, votes },
      decision.status === 'continue'
        ? { ...decision, status: 'failed', error_kind: 'spend_cap', stoppedEarly: true }
        : decision,
    )
  })
}

export function applyJudgeVote(
  item: PendingJudgeAttempt,
  rest: PendingJudgeAttempt[],
  vote: EvalJudgeVote,
  microunits = 0,
  unpriced = false,
): { pendingJudge: PendingJudgeAttempt[]; finalized?: Attempt } {
  const updated: PendingJudgeAttempt = {
    ...item,
    judgeUnpriced: item.judgeUnpriced || unpriced,
    judgeCostMicrounits: item.judgeCostMicrounits + microunits,
    votes: [...item.votes, vote],
  }
  const decision = decideStoryPostJudgeVotes(updated.votes)
  if (decision.status === 'continue') return { pendingJudge: [updated, ...rest] }
  return { pendingJudge: rest, finalized: finalizePendingAttempt(updated, decision) }
}

export function toJudgeVote(
  voteNumber: number,
  result: JsonBatchResult<unknown>,
  detail?: ReturnType<typeof reportFailure>,
): EvalJudgeVote {
  if ('error' in result) {
    const error_kind =
      result.error === 'timeout' || result.error === 'invalid_output' ? result.error : 'provider'
    return { vote: voteNumber, passed: null, error_kind, ...(detail ? { detail } : {}) }
  }
  try {
    const parsed = parseStoryPostJudgeVote(result.result.output)
    return {
      vote: voteNumber,
      passed: evaluateJudgeVoteChecks(parsed.checks),
      checks: parsed.checks,
    }
  } catch {
    return { vote: voteNumber, passed: null, error_kind: 'invalid_output' }
  }
}
