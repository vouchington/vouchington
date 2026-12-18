import { storyPostMetrics } from './story-post-metrics.mts'
import { topicMetrics } from './topic-metrics.mts'
import { bootstrap } from './bootstrap.mts'
import type { Attempt, PlannedCase, Run } from './run-types.mts'

const priorities = {
  required: { target: 100, weight: 4 },
  critical: { target: 80, weight: 4 },
  high: { target: 70, weight: 3 },
  medium: { target: 60, weight: 2 },
  low: { target: 50, weight: 1 },
}

function passesNeeded(percent: number, planned: number) {
  return Math.floor((percent * planned + 99) / 100)
}

export function caseTarget(row: Pick<PlannedCase, 'priority' | 'required'>, planned: number) {
  const priority = row.required ? 'required' : row.priority
  const { target, weight } = priorities[priority]
  return { priority, weight, needed: passesNeeded(target, planned) }
}

export function wilson(passes: number, attempts: number) {
  const z = 1.959963984540054
  const rate = passes / attempts
  const denominator = attempts + z ** 2
  const centre = (passes + z ** 2 / 2) / denominator
  const half = (z * Math.sqrt(passes * (1 - rate) + z ** 2 / 4)) / denominator
  return {
    rate,
    confidence95: {
      low: passes === 0 ? 0 : centre - half,
      high: passes === attempts ? 1 : centre + half,
    },
  }
}

type Result = Pick<Attempt, 'eval_case_id' | 'prompt_version_id' | 'passed' | 'attempt_number'> & {
  grader_detail?: unknown
}

export function runVerdict(test: { verdict: string | null }[]) {
  const verdicts = new Set(test.map(row => row.verdict))
  return verdicts.has('missed')
    ? 'missed'
    : verdicts.size === 1 && verdicts.has('met')
      ? 'met'
      : 'undecided'
}

export function scoreCase(
  row: PlannedCase,
  results: Pick<Result, 'passed'>[],
  planned: number,
  sampling: 'fixed' | 'synchronous' | 'batch',
) {
  const { priority, weight, needed } = caseTarget(row, planned)
  // A split can yield a full sample only because of the opening grades.
  // Batches decide once after two attempts. Decisions checks before every extra call.
  const outcomeDependent =
    sampling !== 'fixed' &&
    planned > 2 &&
    (sampling === 'synchronous' || needed <= 2 || planned - needed < 2)
  const attempts = results.filter(result => result.passed !== null).length
  const passes = results.filter(result => result.passed).length
  const verdict =
    passes >= needed
      ? 'met'
      : passes + planned - attempts < needed && (attempts >= 2 || planned === 1 || row.required)
        ? 'missed'
        : 'undecided'
  return {
    id: row.id,
    priority,
    weight,
    needed,
    passes,
    attempts,
    verdict,
    outcomeDependent,
    measurement: !outcomeDependent && attempts === planned ? wilson(passes, attempts) : null,
  }
}

/** Supply the full planned roster, with the arm under test first. Rates are fractions. */
export async function scoreEvalRun(
  run: Pick<Run, 'status' | 'attempts_per_arm' | 'is_complete_suite'> & {
    arms: readonly (Pick<Run['arms'][number], 'prompt_version_id' | 'provider'> & {
      is_production_equivalent?: boolean
    })[]
  },
  promptVersionIds: readonly string[],
  cases: readonly PlannedCase[],
  results: readonly Result[],
) {
  const planned = run.attempts_per_arm
  if (
    !Number.isSafeInteger(planned) ||
    planned < 1 ||
    new Set(cases.map(row => row.id)).size !== cases.length ||
    new Set(promptVersionIds).size !== promptVersionIds.length
  ) {
    throw new Error('Invalid eval plan')
  }
  const roster = cases.toSorted((a, b) => a.id.localeCompare(b.id))
  const arms = promptVersionIds.map((promptVersionId, index) => {
    const arm = run.arms.find(a => a.prompt_version_id === promptVersionId)
    if (!arm) throw new Error('Unknown eval arm')
    const sampling = run.is_complete_suite
      ? 'fixed'
      : arm.is_production_equivalent === false
        ? 'batch'
        : arm.provider === 'openai'
          ? 'synchronous'
          : 'batch'
    const observations = Map.groupBy(
      results.filter(r => r.prompt_version_id === promptVersionId),
      r => r.eval_case_id,
    )
    const scores = roster.map(row => {
      const rows = observations.get(row.id) ?? []
      if (
        rows.some(r => r.attempt_number < 1 || r.attempt_number > planned) ||
        new Set(rows.map(r => r.attempt_number)).size !== rows.length
      ) {
        throw new Error('Invalid eval attempt ordinal')
      }
      const score = scoreCase(row, rows, planned, sampling)
      return index === 0 ? score : { ...score, verdict: null, needed: null }
    })
    const armObservations = roster.flatMap(row => observations.get(row.id) ?? [])
    const topics = topicMetrics(armObservations)
    const rubric = storyPostMetrics(armObservations)
    return {
      promptVersionId,
      cases: scores,
      ...(topics.length ? { topics } : {}),
      ...(rubric.length ? { rubric } : {}),
    }
  })
  // Keep the same case mix across arms, including for the paired resampling.
  const excluded = new Set(
    arms.flatMap(arm => arm.cases.flatMap(row => (row.outcomeDependent ? [row.id] : []))),
  )
  const measured = arms.map(arm => arm.cases.filter(row => !excluded.has(row.id)))
  const complete =
    run.status === 'completed' &&
    measured.length > 0 &&
    roster.length > excluded.size &&
    measured.every(rows => rows.every(row => row.measurement !== null))
  const summary = complete ? await bootstrap(measured, planned) : null
  const test = arms[0]?.cases ?? []
  const targets = Object.keys(priorities).map(priority => {
    const group = test.filter(row => row.priority === priority)
    return { priority, total: group.length, met: group.filter(row => row.verdict === 'met').length }
  })
  return {
    outcomeDependentCaseCount: excluded.size,
    pilot: planned === 1,
    verdict: runVerdict(test),
    targets,
    arms: arms.map((arm, i) => ({ ...arm, rates: summary?.rates[i] ?? null })),
    gap: summary?.gap ?? null,
  }
}
