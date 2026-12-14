import { describe, expect, it } from 'vitest'
import { bootstrap } from './bootstrap.mts'
import { caseTarget, scoreEvalRun } from './scoring.mts'

const arms = ['test', 'baseline', 'control'].map(prompt_version_id => ({
  prompt_version_id,
  provider: 'anthropic' as const,
}))
const run = { arms, is_complete_suite: false, status: 'completed', attempts_per_arm: 3 } as const
const priorities = ['critical', 'high', 'medium', 'low', 'medium'] as const
const cases = priorities.map((priority, i) => ({ id: String(i), priority, required: false }))
function observations(passes: number[], planned = 3, arm = 'test') {
  return passes.flatMap((count, i) =>
    Array.from({ length: planned }, (_, j) => ({
      prompt_version_id: arm,
      eval_case_id: String(i),
      attempt_number: j + 1,
      passed: j < count,
    })),
  )
}

describe('eval scoring', () => {
  it.each([
    [2, 0, 0, 66],
    [2, 1, 9, 91],
    [2, 2, 34, 100],
    [10, 0, 0, 28],
    [10, 1, 2, 40],
    [10, 5, 24, 76],
    [10, 10, 72, 100],
  ])('matches Wilson for %i attempts with %i passes', async (planned, passes, low, high) => {
    const score = await scoreEvalRun(
      { ...run, attempts_per_arm: planned },
      ['test'],
      cases,
      observations([passes], planned),
    )
    const bounds = score.arms[0]!.cases[0]!.measurement!.confidence95
    expect([bounds.low, bounds.high].map(value => Math.round(100 * value))).toEqual([low, high])
  })

  it('uses integer ceilings including exact multiples', () => {
    expect(caseTarget({ priority: 'high', required: false }, 3).needed).toBe(3)
    expect(caseTarget({ priority: 'low', required: true }, 10).needed).toBe(10)
    expect(cases.slice(0, 4).map(row => caseTarget(row, 10).needed)).toEqual([8, 7, 6, 5])
  })

  it('yields before completing the bootstrap', async () => {
    const pending = bootstrap([[{ passes: 3, weight: 1 }]], 3)
    // An already completed bootstrap would win this race by registration order.
    expect(await Promise.race([pending, Promise.resolve('yielded')])).toBe('yielded')
    expect((await pending).rates[0]!.plain.rate).toBe(1)
  })

  it('matches the five-case example and reference posterior within sampling error', async () => {
    const sample = [1, 3, 3, 3, 2].map((passes, i) => ({
      passes,
      weight: caseTarget(cases[i]!, 3).weight,
    }))
    const {
      rates: [rates],
    } = await bootstrap([sample], 3)
    expect(rates!.plain).toMatchObject({ passes: 12, attempts: 15, rate: 0.8 })
    expect(rates!.weighted).toMatchObject({ passes: 26, attempts: 36, rate: 26 / 36 })
    const { plain, weighted } = rates!
    expect(plain.credible95.low).toBeCloseTo(0.475, 1)
    expect(plain.credible95.high).toBeCloseTo(0.931, 1)
    expect(weighted.credible95.low).toBeCloseTo(0.392, 1)
    expect(weighted.credible95.high).toBeCloseTo(0.932, 1)
  })

  it('keeps early and split verdicts without treating the extra attempt as fixed', async () => {
    const roster = ['0', '1', '2'].map(id => ({ ...cases[2]!, id }))
    const rows = observations([2, 0, 1], 2)
    rows.push({ ...rows[4]!, attempt_number: 3 })
    const score = await scoreEvalRun(run, ['test'], roster, rows)
    expect(score.outcomeDependentCaseCount).toBe(3)
    expect(score.arms[0]!.cases.map(row => row.verdict)).toEqual(['met', 'missed', 'met'])
    expect(score.arms[0]!.cases.map(row => row.measurement)).toEqual([null, null, null])
    expect(score.arms[0]!.rates).toBeNull()
  })

  it('measures a complete suite even when the opening grades would decide a normal run', async () => {
    const score = await scoreEvalRun(
      { ...run, is_complete_suite: true },
      ['test'],
      cases.slice(0, 1),
      observations([0]),
    )
    expect(score.outcomeDependentCaseCount).toBe(0)
    expect(score.arms[0]!.cases[0]!.measurement!.rate).toBe(0)
    expect(score.arms[0]!.rates!.plain.attempts).toBe(3)
  })

  it('resamples only fixed cases in both arms and counts excluded cases once', async () => {
    const plan = { ...run, attempts_per_arm: 5 }
    const ids = ['test', 'baseline']
    const rows = [
      ...observations([5, 5, 3, 4, 2], 5),
      ...observations([5, 5, 1, 2, 0], 5, 'baseline'),
    ]
    const score = await scoreEvalRun(plan, ids, cases, rows)
    expect(score.outcomeDependentCaseCount).toBe(2)
    expect(score.arms[0]!.rates!.plain).toMatchObject({ passes: 9, attempts: 15 })
    expect(score.arms[0]!.rates!.weighted).toMatchObject({ passes: 14, attempts: 25 })
    expect(score.arms[1]!.rates!.plain).toMatchObject({ passes: 3, attempts: 15 })
    expect(score.gap!.difference).toBeCloseTo(0.4)
    expect(await scoreEvalRun(plan, ids, cases.toReversed(), rows.toReversed())).toEqual(score)
  })

  it('accounts for synchronous stops after the opening round', async () => {
    const plan = {
      ...run,
      attempts_per_arm: 5,
      arms: [{ prompt_version_id: 'test', provider: 'openai' }],
    } as const
    const rows = observations([2], 5)
    rows[4]!.passed = true
    const score = await scoreEvalRun(plan, ['test'], [{ ...cases[2]!, id: '0' }], rows)
    expect(score.arms[0]!.cases[0]).toMatchObject({ verdict: 'met', measurement: null })
    expect(score.outcomeDependentCaseCount).toBe(1)
  })

  it('keeps early verdicts, required failures and unrun cases without quoting partial rates', async () => {
    const roster = cases.map(row => ({ ...row, required: row.id === '3' }))
    const score = await scoreEvalRun(
      run,
      ['test', 'control'],
      roster,
      observations([1, 2, 2, 1], 2),
    )
    expect(score.arms[0]!.cases.map(row => row.verdict)).toEqual([
      'missed',
      'undecided',
      'met',
      'missed',
      'undecided',
    ])
    expect(score.arms[0]!.cases[3]).toMatchObject({ weight: 4, needed: 3, measurement: null })
    expect(score.targets).toContainEqual({ priority: 'required', total: 1, met: 0 })
    expect(score.arms.map(arm => arm.rates)).toEqual([null, null])
    expect(score.gap).toBeNull()
  })

  it('labels pilots with counts and compares the test arm against the baseline', async () => {
    const score = await scoreEvalRun(
      { ...run, attempts_per_arm: 1 },
      ['test', 'baseline'],
      cases.slice(0, 1),
      [...observations([1], 1), ...observations([0], 1, 'baseline')],
    )
    expect(score.pilot).toBe(true)
    expect(score.arms[0]!.rates!.plain).toMatchObject({ passes: 1, attempts: 1, rate: 1 })
    expect(score.arms[0]!.rates!.plain.credible95.high).toBeLessThan(1)
    expect(score.gap!.difference).toBe(1)
    expect(score.gap!.credible95.low).toBeLessThan(0)
    expect(score.gap!.credible95.high).toBeGreaterThan(0)
  })
  it('withholds both rates and the gap when only the baseline lacks a grade', async () => {
    const rows = [...observations([2], 2), ...observations([2], 2, 'baseline')]
    const score = await scoreEvalRun(
      { ...run, attempts_per_arm: 2 },
      ['test', 'baseline'],
      cases.slice(0, 1),
      [...rows.slice(0, -1), { ...rows[3]!, passed: null }],
    )
    expect(score.arms[1]!.cases[0]).toMatchObject({ verdict: null, attempts: 1, measurement: null })
    expect(score.arms[0]!.rates).toBeNull()
    expect(score.gap).toBeNull()
  })
  it('rejects repeated observations and suppresses rates on a cancelled run', async () => {
    const rows = observations([2], 2)
    await expect(scoreEvalRun(run, ['test'], cases, [...rows, rows[0]!])).rejects.toThrow('ordinal')
    const score = await scoreEvalRun(
      { ...run, attempts_per_arm: 2, status: 'cancelled' },
      ['test'],
      cases.slice(0, 1),
      rows,
    )
    expect(score.arms[0]!.rates).toBeNull()
  })

  it('aggregates deterministic and judge rubric check rates for story_post runs', async () => {
    const storyCases = cases.slice(0, 1)
    const score = await scoreEvalRun(
      {
        ...run,
        attempts_per_arm: 3,
        arms: [
          { prompt_version_id: 'test', provider: 'anthropic', is_production_equivalent: false },
        ],
      },
      ['test'],
      storyCases,
      [
        {
          prompt_version_id: 'test',
          eval_case_id: '0',
          attempt_number: 1,
          passed: true,
          grader_detail: {
            kind: 'story_post',
            deterministic: {
              checks: {
                title_length: { pass: true, critical: true },
                summary_length: { pass: true },
              },
            },
            judge: {
              checks: {
                grounded_in_sources: { passes: 2, total: 2, critical: true },
                concise_summary_structure: { passes: 0, total: 2, critical: false },
                no_publication_in_title: { passes: 2, total: 3 },
              },
            },
          },
        },
        {
          prompt_version_id: 'test',
          eval_case_id: '0',
          attempt_number: 2,
          passed: false,
          grader_detail: {
            kind: 'story_post',
            deterministic: {
              checks: {
                title_length: { pass: true, critical: true },
                summary_length: { pass: false },
              },
            },
            judge: {
              checks: {
                grounded_in_sources: { passes: 0, total: 2, critical: true },
                concise_summary_structure: { passes: 2, total: 2, critical: false },
                no_publication_in_title: { passes: 1, total: 3 },
              },
            },
          },
        },
        {
          prompt_version_id: 'test',
          eval_case_id: '0',
          attempt_number: 3,
          passed: null,
          grader_detail: { kind: 'other' },
        },
      ],
    )
    expect(score.arms[0]!.rubric).toEqual([
      {
        rule: 'title_length',
        source: 'deterministic',
        critical: true,
        passed: 2,
        total: 2,
        rate: 1,
      },
      {
        rule: 'summary_length',
        source: 'deterministic',
        critical: true,
        passed: 1,
        total: 2,
        rate: 0.5,
      },
      {
        rule: 'grounded_in_sources',
        source: 'judge',
        critical: true,
        passed: 1,
        total: 2,
        rate: 0.5,
      },
      {
        rule: 'concise_summary_structure',
        source: 'judge',
        critical: false,
        passed: 1,
        total: 2,
        rate: 0.5,
      },
      {
        rule: 'no_publication_in_title',
        source: 'judge',
        critical: true,
        passed: 1,
        total: 2,
        rate: 0.5,
      },
    ])
  })
})
