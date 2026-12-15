import { describe, expect, it } from 'vitest'
import { gradeClassifierOutput } from './classifier-grader.mts'
import type { EvalSnapshot } from './render.mts'

const snapshot: EvalSnapshot = {
  id: 'case',
  input_snapshot: { title: 'Test', body: 'Test' },
  expected_labels: ['positive'],
  candidate_snapshot: ['positive', 'negative'].map(key => ({ key, title: key, body: '' })),
}
const bounds = { default: { lower: 0.25, upper: 0.75 }, candidates: {} }
describe('classifier band grading', () => {
  it.each([
    [0, false, true, false, true],
    [0.25, true, true, false, false],
    [0.5, true, true, false, false],
    [0.75, true, false, false, false],
    [1, true, false, true, false],
  ] as const)(
    'grades golden and binary labels at %s',
    (score, positive, negative, strictPositive, strictNegative) => {
      const golden: EvalSnapshot = {
        ...snapshot,
        candidate_snapshot: snapshot.candidate_snapshot.map(c => ({
          ...c,
          acceptableBands:
            c.key === 'positive' ? ['at-or-above-upper', 'between'] : ['below-lower', 'between'],
        })),
      }
      for (const [input, pos, neg] of [
        [golden, positive, negative],
        [snapshot, strictPositive, strictNegative],
      ] as const) {
        for (const [a, b, passed] of [
          [score, 0, pos],
          [1, score, neg],
        ] as const) {
          const grade = gradeClassifierOutput(
            'noul',
            input,
            {
              scores: [
                { key: 'positive', probability: a },
                { key: 'negative', probability: b },
              ],
            },
            bounds,
          )
          expect(grade.passed).toBe(passed)
          expect(grade.candidate_scores).toEqual({ positive: a, negative: b })
        }
      }
    },
  )
})
