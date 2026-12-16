import type { EvalJudgeVote } from '@services/evals/judge-types'
import type { StoryPostDeterministicResult } from './story-post-deterministic.mts'

export const STORY_POST_RUBRIC = [
  { key: 'grounded_in_sources', critical: true },
  { key: 'names_main_event', critical: true },
  { key: 'neutral_tone', critical: true },
  { key: 'no_publication_in_title', critical: true },
  { key: 'concise_summary_structure', critical: false },
] as const

export type StoryPostRubricRuleKey = (typeof STORY_POST_RUBRIC)[number]['key']
type StoryPostJudgeCheckResult = { pass: boolean; reason: string }
export type StoryPostJudgeVoteOutput = {
  checks: Record<StoryPostRubricRuleKey, StoryPostJudgeCheckResult>
}

const RUBRIC_KEYS = new Set<string>(STORY_POST_RUBRIC.map(rule => rule.key))

export function parseStoryPostJudgeVote(value: unknown): StoryPostJudgeVoteOutput {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new TypeError('Invalid story post judge vote')
  }
  const topKeys = Object.keys(value)
  if (
    topKeys.length !== 1 ||
    !('checks' in value) ||
    !value.checks ||
    typeof value.checks !== 'object' ||
    Array.isArray(value.checks)
  ) {
    throw new TypeError('Invalid story post judge vote')
  }
  const checks = value.checks as Record<string, unknown>
  const checkKeys = Object.keys(checks)
  if (
    checkKeys.length !== STORY_POST_RUBRIC.length ||
    !checkKeys.every(key => RUBRIC_KEYS.has(key))
  ) {
    throw new TypeError('Invalid story post judge vote')
  }
  for (const key of checkKeys) {
    const entry = checks[key]
    if (
      !entry ||
      typeof entry !== 'object' ||
      Array.isArray(entry) ||
      Object.keys(entry).length !== 2 ||
      !('pass' in entry) ||
      !('reason' in entry) ||
      typeof entry.pass !== 'boolean' ||
      typeof entry.reason !== 'string' ||
      entry.reason.trim().length === 0
    ) {
      throw new TypeError('Invalid story post judge vote')
    }
  }
  return { checks: checks as Record<StoryPostRubricRuleKey, StoryPostJudgeCheckResult> }
}

export function evaluateJudgeVoteChecks(
  checks: Record<StoryPostRubricRuleKey, StoryPostJudgeCheckResult>,
): boolean {
  return STORY_POST_RUBRIC.every(rule => !rule.critical || checks[rule.key].pass)
}

export type StoryPostVoteDecision =
  | {
      status: 'decided'
      passed: boolean
      stoppedEarly: boolean
      passes: number
      failures: number
      errors: number
      totalVotes: number
    }
  | {
      status: 'failed'
      error_kind: 'grader' | 'spend_cap'
      stoppedEarly: boolean
      passes: number
      failures: number
      errors: number
      totalVotes: number
    }
  | { status: 'continue'; passes: number; failures: number; errors: number; totalVotes: number }

/** Majority of 3 judge votes, stopping early once 2 agree or no majority remains achievable. */
export function decideStoryPostJudgeVotes(votes: readonly EvalJudgeVote[]): StoryPostVoteDecision {
  const passes = votes.filter(vote => vote.passed === true).length
  const failures = votes.filter(vote => vote.passed === false).length
  const errors = votes.filter(vote => vote.passed === null).length
  const totalVotes = votes.length
  const remaining = Math.max(0, 3 - totalVotes)
  if (passes >= 2) {
    return {
      status: 'decided',
      passed: true,
      stoppedEarly: totalVotes < 3,
      passes,
      failures,
      errors,
      totalVotes,
    }
  }
  if (failures >= 2) {
    return {
      status: 'decided',
      passed: false,
      stoppedEarly: totalVotes < 3,
      passes,
      failures,
      errors,
      totalVotes,
    }
  }
  if (passes + remaining < 2 && failures + remaining < 2) {
    const error_kind = votes.some(vote => vote.passed === null && vote.error_kind === 'spend_cap')
      ? 'spend_cap'
      : 'grader'
    return {
      status: 'failed',
      error_kind,
      stoppedEarly: totalVotes < 3,
      passes,
      failures,
      errors,
      totalVotes,
    }
  }
  return { status: 'continue', passes, failures, errors, totalVotes }
}

export function buildStoryPostGraderDetail(
  deterministic: Omit<StoryPostDeterministicResult, 'output'> | Record<string, unknown>,
  judge: {
    votes: readonly EvalJudgeVote[]
    decision: Exclude<StoryPostVoteDecision, { status: 'continue' }>
    cost_microunits: number
    unpriced: boolean
  } | null,
  unpriced: boolean,
) {
  if (!judge) return { kind: 'story_post' as const, deterministic, judge: null, unpriced }
  const validVotes = judge.votes.filter(
    (vote): vote is Extract<EvalJudgeVote, { passed: boolean }> => vote.passed !== null,
  )
  const checks = Object.fromEntries(
    STORY_POST_RUBRIC.map(({ key, critical }) => [
      key,
      {
        critical,
        passes: validVotes.filter(vote => vote.checks[key].pass).length,
        total: validVotes.length,
      },
    ]),
  )
  return {
    kind: 'story_post' as const,
    deterministic,
    judge: {
      passes: judge.decision.passes,
      failures: judge.decision.failures,
      errors: judge.decision.errors,
      total_votes: judge.decision.totalVotes,
      stopped_early: judge.decision.stoppedEarly,
      cost_microunits: judge.cost_microunits,
      unpriced: judge.unpriced,
      checks,
      votes: judge.votes,
    },
    unpriced,
  }
}
