import { describe, expect, it } from 'vitest'
import { evalThresholds } from './thresholds.mts'

const cases = [{ id: 'case', expected_labels: ['a', 'b'] }]
const result = {
  prompt_version_id: 'test',
  eval_case_id: 'case',
  passed: false,
  is_production_equivalent: true,
  candidate_scores: { a: 0.9, b: 0.6, c: 0.6, d: 0.1 },
}

describe('offline eval threshold curves', () => {
  it('groups tied scores and counts each candidate once, including failed grades', () => {
    const analysis = evalThresholds(
      'test',
      cases,
      [result, { ...result, passed: null }, { ...result, prompt_version_id: 'control' }],
      0.8,
    )
    expect(analysis.upper).toHaveLength(3)
    expect(analysis.upper[0]).toMatchObject({
      threshold: 0.8999,
      predicted: 1,
      correct: 1,
      relevant: 2,
      precision: 1,
      recall: 0.5,
      f1: 2 / 3,
    })
    expect(analysis.upper[1]).toMatchObject({
      threshold: 0.5999,
      precision: 2 / 3,
      recall: 1,
      f1: 0.8,
    })
    expect(analysis.lower[0]).toMatchObject({
      threshold: 0.1001,
      precision: 1,
      recall: 0.5,
      f1: 2 / 3,
    })
    expect(analysis.lower[1]).toMatchObject({
      threshold: 0.6001,
      precision: 2 / 3,
      recall: 1,
      f1: 0.8,
    })
  })
  it('excludes non-equivalent attempts even for the selected prompt version', () => {
    const excluded = { ...result, is_production_equivalent: false }
    expect(evalThresholds('test', cases, [excluded], 0.8)).toMatchObject({
      lower: [],
      upper: [],
      suggestion: null,
      reason: 'insufficient_evidence',
    })
    expect(evalThresholds('test', cases, [result, excluded], 0.8)).toEqual(
      evalThresholds('test', cases, [result], 0.8),
    )
  })
  it('handles endpoints and fractional scores without rounding a strict vote to neutral', () => {
    const analysis = evalThresholds(
      'test',
      cases,
      [{ ...result, candidate_scores: { a: 1, b: 0.80001, c: 0.19999, d: 0 } }],
      1,
    )
    expect(analysis.upper.map(point => point.threshold)).toEqual([0.9999, 0.8, 0.1999])
    expect(analysis.lower.map(point => point.threshold)).toEqual([0.0001, 0.2, 0.8001])
  })
  it('rejects invalid floors and unlabelled observations', () => {
    expect(() => evalThresholds('test', cases, [result], NaN)).toThrow('precision floor')
    expect(() => evalThresholds('test', [], [result], 1)).toThrow('expected labels')
  })
  it('selects the best F1 on each curve subject to an inclusive precision floor', () => {
    const strict = evalThresholds('test', cases, [result], 0.8)
    expect(strict.suggestion).toEqual({ lower: 0.1001, upper: 0.8999 })
    expect(strict.reason).toBeNull()
    const relaxed = evalThresholds('test', cases, [result], 2 / 3)
    expect(relaxed).toMatchObject({
      suggestion: null,
      reason: 'bounds_cross',
      message: 'The bounds cross at this precision floor.',
      precisionFloor: 2 / 3,
    })
    expect(relaxed.upper).toEqual(strict.upper)
    expect(relaxed.lower).toEqual(strict.lower)
  })
  it('rejects equal bounds and distinguishes them from missing evidence', () => {
    const tied = { ...result, candidate_scores: { a: 0.5001, c: 0.4999 } }
    expect(evalThresholds('test', cases, [tied], 1)).toMatchObject({
      suggestion: null,
      reason: 'bounds_cross',
    })
    expect(evalThresholds('test', cases, [], 1)).toMatchObject({
      suggestion: null,
      reason: 'insufficient_evidence',
    })
    const inverted = { ...result, candidate_scores: { a: 0.2, c: 0.8 } }
    expect(evalThresholds('test', cases, [inverted], 1).reason).toBe('insufficient_evidence')
  })
  it('rejects scores outside the classifier domain', () => {
    expect(() =>
      evalThresholds('test', cases, [{ ...result, candidate_scores: { a: 1.1 } }], 1),
    ).toThrow('probability')
  })
  it('filters curves to a single candidate key when requested', () => {
    const analysis = evalThresholds(
      'test',
      [{ id: 'case', expected_labels: ['a'] }],
      [
        {
          prompt_version_id: 'test',
          eval_case_id: 'case',
          passed: false,
          is_production_equivalent: true,
          candidate_scores: { a: 0.9, b: 0.8 },
        },
        {
          prompt_version_id: 'test',
          eval_case_id: 'case',
          passed: false,
          is_production_equivalent: true,
          candidate_scores: { a: 0.7, b: 0.2 },
        },
      ],
      1,
      { candidateKey: 'a' },
    )
    expect(analysis.upper.map(point => point.threshold)).toEqual([0.8999, 0.6999])
    expect(analysis.lower.map(point => point.threshold)).toEqual([0.7001, 0.9001])
    expect(analysis.lower.every(point => point.correct === 0)).toBe(true)
    expect(analysis.suggestion).toBeNull()
    expect(analysis.reason).toBe('insufficient_evidence')
  })
})
