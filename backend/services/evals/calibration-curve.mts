import { wilson } from './scoring.mts'
import type { Field } from './calibration-sampling.mts'

type Observation = { label: string | null; rank: number; distance: number; stale: boolean }

export function calibrationCurve(
  field: Field,
  rows: Observation[],
  current: number,
  floor: number,
  limit: number,
) {
  const similarity = field.endsWith('_similarity')
  const ranked = field === 'story_distance' || field === 'search_distance'
  const usable = rows.filter(
    row => !row.stale && (row.label === 'same' || row.label === 'different'),
  )
  const relevant = usable.filter(row => row.label === 'same').length
  const eligible = usable.filter(row => !ranked || row.rank <= limit)
  const inLimit = eligible.filter(row => row.label === 'same').length
  const results = rows.filter(row => !row.stale && row.rank <= limit)
  const thresholds = new Set([current, 0, similarity ? 1 : 2])
  for (const { distance } of field === 'search_distance' ? results : eligible) {
    // Use the first four-decimal setting that includes the observation.
    let value = similarity
      ? Math.floor((1 - distance) * 10000) / 10000
      : (Math.floor(distance * 10000) + 1) / 10000
    // Duplicate detection compares distance to 1 - cutoff, which can round down.
    if (field === 'spam_similarity' && distance > 1 - value)
      value = Math.round(value * 10000 - 1) / 10000
    if (value >= 0 && value <= (similarity ? 1 : 2)) thresholds.add(value)
  }
  const points = [...thresholds]
    .toSorted((a, b) => (similarity ? b - a : a - b))
    .map(threshold => {
      let predicted = 0
      let correct = 0
      for (const row of eligible) {
        const match =
          field === 'spam_similarity'
            ? row.distance <= 1 - threshold
            : similarity
              ? 1 - row.distance >= threshold
              : row.distance < threshold
        if (match) {
          predicted++
          if (row.label === 'same') correct++
        }
      }
      return {
        threshold,
        predicted,
        correct,
        relevant,
        missedLimit: relevant - inLimit,
        missedThreshold: inLimit - correct,
        precision: predicted ? wilson(correct, predicted) : null,
        recall: relevant ? wilson(correct, relevant) : null,
        f1: correct ? (2 * correct) / (predicted + relevant) : 0,
        cleared:
          field === 'search_distance' && results.length
            ? results.filter(row => row.distance < threshold).length / results.length
            : null,
      }
    })
  let suggestion = null
  for (const point of points) {
    if (
      point.correct &&
      point.precision &&
      point.precision.rate >= floor &&
      (!suggestion || point.f1 > suggestion.f1)
    )
      suggestion = point
  }
  return {
    // Ranked, banded sampling does not provide population inclusion probabilities.
    rateScope: 'sample' as const,
    points,
    suggestion,
    limit: ranked ? limit : null,
    size: usable.length,
    topK: relevant ? inLimit / relevant : null,
  }
}
