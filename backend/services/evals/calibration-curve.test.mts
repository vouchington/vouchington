import { describe, it, expect } from 'vitest'
import { calibrationCurve } from './calibration-curve.mts'
describe('embedding thresholds', () => {
  const rows = [0.1, 0.2, 0.3, 0.4].map((distance, i) => ({
    distance,
    rank: i + 1,
    label: i === 1 ? 'different' : 'same',
    stale: false,
  }))
  it('counts strict boundaries and separates misses before retrieval', () => {
    const result = calibrationCurve('story_distance', rows, 0.3, 0.6, 3)
    expect(result.points.find(p => p.threshold === 0.3)).toMatchObject({
      correct: 1,
      predicted: 2,
      relevant: 3,
      missedLimit: 1,
      missedThreshold: 1,
      precision: { rate: 0.5 },
      recall: { rate: 1 / 3 },
    })
    expect(result.suggestion).toMatchObject({ correct: 2, threshold: 0.3001, f1: 2 / 3 })
    expect(result.suggestion?.precision?.confidence95.low).toBeCloseTo(0.20766, 4)
  })
  it('includes similarity equality, excludes stale labels and reports an unreachable floor', () => {
    const adjusted = [{ ...rows[0]!, stale: true }, ...rows.slice(1)]
    expect(calibrationCurve('ban_evasion_similarity', adjusted, 0.8, 0.99, 5).suggestion).toBeNull()
    expect(
      calibrationCurve('spam_similarity', [{ ...rows[0]!, distance: 0.25 }], 0.75, 1, 5).suggestion
        ?.threshold,
    ).toBe(0.75)
  })
  it('uses a representable cutoff that includes the spam observation', () => {
    const curve = calibrationCurve('spam_similarity', [rows[0]!], 0.99, 1, 5)
    expect(curve.suggestion).toMatchObject({ threshold: 0.8999, correct: 1 })
  })
  it('measures top K separately from cutoff coverage', () => {
    const result = calibrationCurve('search_distance', rows, 0.2, 0.9, 2)
    expect(result.topK).toBe(1 / 3)
    expect(result.points.find(p => p.threshold === 0.2)?.cleared).toBe(0.5)
  })
})
