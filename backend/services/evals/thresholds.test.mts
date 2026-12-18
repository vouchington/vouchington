import { describe, expect, it, onTestFinished } from 'vitest'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { createClassifierFixture } from '../../test-helpers/data-stores/psql/classifiers.mts'
import { createTestUser } from '../../test-helpers/entities/users.mts'
import { createEvalSet } from './sets.mts'
import { evalConfig } from './config.mts'
import { getEvalSetThresholds } from './precision-floor.mts'
import { evalStoryChoiceThresholds } from './story-choice-thresholds.mts'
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

  it('builds a lower-bound curve for story_choice including none and high-confidence wrong picks', async () => {
    const storyCases = [
      { id: 'c1', expected_labels: ['story:s1'] },
      { id: 'c2', expected_labels: ['story:s2'] },
      { id: 'c3', expected_labels: ['none'] },
      { id: 'c4', expected_labels: ['story:s4'] },
    ]
    const attempts: Parameters<typeof evalStoryChoiceThresholds>[2] = [
      {
        prompt_version_id: 'p1',
        eval_case_id: 'c1',
        passed: true,
        is_production_equivalent: true,
        candidate_scores: { 'story:s1': 0.9, 'story:s2': 0.05 },
      },
      {
        prompt_version_id: 'p1',
        eval_case_id: 'c2',
        passed: true,
        is_production_equivalent: true,
        candidate_scores: { 'story:s2': 0.7, 'story:s1': 0.1 },
      },
      {
        prompt_version_id: 'p1',
        eval_case_id: 'c3',
        passed: false,
        is_production_equivalent: true,
        candidate_scores: { 'story:s9': 0.8 },
      },
      {
        prompt_version_id: 'p1',
        eval_case_id: 'c4',
        passed: false,
        is_production_equivalent: true,
        // Wrong candidate wins above lower thresholds.
        candidate_scores: { 'story:other': 0.95, 'story:s4': 0.02 },
      },
      {
        prompt_version_id: 'p1',
        eval_case_id: 'c1',
        passed: true,
        is_production_equivalent: false,
        candidate_scores: { 'story:s1': 0.6 },
      },
    ]

    const strict = evalStoryChoiceThresholds('p1', storyCases, attempts, 0.9)
    expect(strict.upper).toEqual([])
    expect(strict.lower.map(p => p.threshold)).toEqual([0.95, 0.9, 0.8, 0.7])
    expect(strict.suggestion).toBeNull()
    expect(strict.reason).toBe('insufficient_evidence')

    const balanced = evalStoryChoiceThresholds('p1', storyCases, attempts, 0.5)
    expect(balanced.suggestion).toEqual({ lower: 0.7, upper: null })
    expect(balanced.lower[3]).toMatchObject({
      threshold: 0.7,
      predicted: 4,
      correct: 2,
      relevant: 3,
      precision: 0.5,
      recall: 2 / 3,
    })

    // Clamps 1.0 to 0.9999 and handles inclusive 4-decimal ticks.
    const clamped = evalStoryChoiceThresholds(
      'p1',
      [{ id: 'c1', expected_labels: ['story:s1'] }],
      [
        {
          prompt_version_id: 'p1',
          eval_case_id: 'c1',
          passed: true,
          is_production_equivalent: true,
          candidate_scores: { 'story:s1': 1 },
        },
      ],
      0.8,
    )
    expect(clamped.suggestion).toEqual({ lower: 0.9999, upper: null })

    // None-only evidence yields no lower-bound suggestion.
    expect(
      evalStoryChoiceThresholds(
        'p1',
        [{ id: 'c3', expected_labels: ['none'] }],
        [attempts[2]!],
        0.8,
      ),
    ).toMatchObject({ suggestion: null, reason: 'insufficient_evidence' })

    // getEvalSetThresholds passes graderKind='story_choice' from the stored eval set.
    onTestFinished(overrideDynamicConfigFieldsForTest(evalConfig, { global_enabled: true }))
    const admin = await createTestUser({ administrator: true })
    const { storyClassifierId } = await createClassifierFixture()
    const setId = await createEvalSet(admin.id, {
      classifierId: storyClassifierId,
      communityId: null,
      graderKind: 'story_choice',
      precisionFloor: 0.5,
    })
    expect(await getEvalSetThresholds(admin.id, setId, 'p1', storyCases, attempts)).toMatchObject({
      upper: [],
      suggestion: { lower: 0.7, upper: null },
    })

    expect(() =>
      evalStoryChoiceThresholds(
        'p1',
        [{ id: 'c1', expected_labels: ['story:s1'] }],
        [{ ...attempts[0]!, candidate_scores: { 'story:s1': 1.1 } }],
        0.5,
      ),
    ).toThrow('probability')
  })
})
