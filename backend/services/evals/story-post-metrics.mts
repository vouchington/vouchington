type RuleAccumulator = {
  rule: string
  source: 'deterministic' | 'judge'
  critical: boolean
  passed: number
  total: number
}

function addCheck(
  counts: Map<string, RuleAccumulator>,
  rule: string,
  source: 'deterministic' | 'judge',
  critical: boolean,
  pass: boolean,
) {
  const key = `${source}:${rule}`
  const entry = counts.get(key) ?? { rule, source, critical, passed: 0, total: 0 }
  counts.set(key, { ...entry, total: entry.total + 1, passed: entry.passed + Number(pass) })
}

/** Tally deterministic and rubric-judge check pass rates across graded story-post attempts. */
export function storyPostMetrics(
  rows: readonly { passed: boolean | null; grader_detail?: unknown }[],
) {
  const counts = new Map<string, RuleAccumulator>()
  for (const { passed, grader_detail: detail } of rows) {
    if (
      passed === null ||
      !detail ||
      typeof detail !== 'object' ||
      !('kind' in detail) ||
      detail.kind !== 'story_post'
    )
      continue
    if (
      'deterministic' in detail &&
      detail.deterministic &&
      typeof detail.deterministic === 'object'
    ) {
      const det = detail.deterministic as { checks?: Record<string, unknown> }
      if (det.checks && typeof det.checks === 'object') {
        for (const [rule, entry] of Object.entries(det.checks)) {
          if (
            entry &&
            typeof entry === 'object' &&
            'pass' in entry &&
            typeof entry.pass === 'boolean'
          ) {
            const critical =
              'critical' in entry && typeof entry.critical === 'boolean' ? entry.critical : true
            addCheck(counts, rule, 'deterministic', critical, entry.pass)
          }
        }
      }
    }
    if ('judge' in detail && detail.judge && typeof detail.judge === 'object') {
      const judge = detail.judge as { checks?: Record<string, unknown> }
      if (judge.checks && typeof judge.checks === 'object') {
        for (const [rule, entry] of Object.entries(judge.checks)) {
          if (
            entry &&
            typeof entry === 'object' &&
            'passes' in entry &&
            'total' in entry &&
            typeof entry.passes === 'number' &&
            typeof entry.total === 'number' &&
            entry.total > 0
          ) {
            const critical =
              'critical' in entry && typeof entry.critical === 'boolean' ? entry.critical : true
            addCheck(counts, rule, 'judge', critical, entry.passes > entry.total / 2)
          }
        }
      }
    }
  }
  return Array.from(counts.values(), entry => ({
    ...entry,
    rate: entry.total ? entry.passed / entry.total : null,
  }))
}
