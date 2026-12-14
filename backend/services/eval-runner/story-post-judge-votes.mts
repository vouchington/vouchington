import type { JsonBatchResult } from '@modules/model-providers'
import type { EvalJudgeVote, PendingJudgeAttempt } from '@services/evals/job-store'
import type { Attempt } from '@services/evals/run-types'
import type { reportFailure } from './failures.mts'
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

export function finalizeCappedPending(
  pendingJudge: PendingJudgeAttempt[],
  attempts: Attempt[],
): void {
  for (const item of pendingJudge) {
    const votes: EvalJudgeVote[] = [
      ...item.votes,
      { vote: item.votes.length + 1, passed: null, error_kind: 'spend_cap' },
    ]
    const decision = decideStoryPostJudgeVotes(votes)
    attempts.push(
      finalizePendingAttempt(
        { ...item, votes },
        decision.status === 'continue'
          ? { ...decision, status: 'failed', error_kind: 'spend_cap', stoppedEarly: true }
          : decision,
      ),
    )
  }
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
