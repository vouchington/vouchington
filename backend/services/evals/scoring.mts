import { bootstrap } from './bootstrap.mts'
import type { EvalCase } from './cases.mts'
import type { Attempt, Run } from './run-types.mts'

const priorities = {
  required: { target: 100, weight: 4 },
  critical: { target: 80, weight: 4 },
  high: { target: 70, weight: 3 },
  medium: { target: 60, weight: 2 },
  low: { target: 50, weight: 1 },
}

export function passesNeeded(percent: number, planned: number) {
  return Math.floor((percent * planned + 99) / 100)
}

export function caseTarget(row: Pick<EvalCase, 'priority' | 'required'>, planned: number) {
  const priority = row.required ? 'required' : row.priority
  const { target, weight } = priorities[priority]
  return { priority, weight, needed: passesNeeded(target, planned) }
}

function wilson(passes: number, attempts: number) {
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

type PlannedCase = Pick<EvalCase, 'id' | 'priority' | 'required'>
type Result = Pick<Attempt, 'eval_case_id' | 'prompt_version_id' | 'passed' | 'attempt_number'>

function scoreCase(row: PlannedCase, results: Result[], planned: number) {
  const { priority, weight, needed } = caseTarget(row, planned)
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
    measurement: attempts === planned ? wilson(passes, attempts) : null,
  }
}

/** Supply the full planned roster, with the arm under test first. Rates are fractions. */
export async function scoreEvalRun(
  run: Pick<Run, 'status' | 'attempts_per_arm'>,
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
      const score = scoreCase(row, rows, planned)
      return index === 0 ? score : { ...score, verdict: null, needed: null }
    })
    return { promptVersionId, cases: scores }
  })
  const complete =
    run.status === 'completed' &&
    roster.length > 0 &&
    arms.length > 0 &&
    arms.every(arm => arm.cases.every(row => row.measurement !== null))
  const summary = complete
    ? await bootstrap(
        arms.map(arm => arm.cases),
        planned,
      )
    : null
  const test = arms[0]?.cases ?? []
  const targets = Object.keys(priorities).map(priority => {
    const group = test.filter(row => row.priority === priority)
    return { priority, total: group.length, met: group.filter(row => row.verdict === 'met').length }
  })
  return {
    pilot: planned === 1,
    verdict: test.some(row => row.verdict === 'missed')
      ? 'missed'
      : test.length > 0 && test.every(row => row.verdict === 'met')
        ? 'met'
        : 'undecided',
    targets,
    arms: arms.map((arm, i) => ({ ...arm, rates: summary?.rates[i] ?? null })),
    gap: summary?.gap ?? null,
  }
}
