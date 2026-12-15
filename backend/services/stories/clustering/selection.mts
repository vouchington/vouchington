import {
  classifierDecisionResultKey,
  type PersistedClassifierDecisionResult,
} from '@services/classifiers'

type StoryClusteringOutcome =
  | { kind: 'none' }
  | { kind: 'existing_story'; storyId: string }
  | { kind: 'standalone'; rssFeedItemId: string }

type StoryFamilyResult = Extract<
  PersistedClassifierDecisionResult,
  { candidateKind: 'story' | 'rss_feed_item' }
>

function selectHighestCleared<T>(
  entries: readonly T[],
  getProbability: (entry: T) => number,
  getKey: (entry: T) => string,
  getLowerThreshold: (entry: T) => number,
): T | null {
  const cleared = entries.filter(entry => getProbability(entry) >= getLowerThreshold(entry))
  if (cleared.length === 0) return null
  return cleared.reduce((best, entry) => {
    const probability = getProbability(entry)
    const bestProbability = getProbability(best)
    if (probability !== bestProbability) {
      return probability > bestProbability ? entry : best
    }
    return getKey(entry) < getKey(best) ? entry : best
  })
}

function isStoryFamilyResult(
  result: PersistedClassifierDecisionResult,
): result is StoryFamilyResult {
  return result.candidateKind === 'story' || result.candidateKind === 'rss_feed_item'
}

function outcomeFor(result: StoryFamilyResult): StoryClusteringOutcome {
  return result.candidateKind === 'story'
    ? { kind: 'existing_story', storyId: result.storyId }
    : { kind: 'standalone', rssFeedItemId: result.rssFeedItemId }
}

/**
 * Selects the winning candidate key from raw bound-candidate probabilities using a single lower
 * threshold, matching `selectStoryClusteringOutcome` so offline eval grading cannot diverge.
 */
export function selectStoryChoiceKey(
  scores: Readonly<Record<string, number>>,
  lowerThreshold: number,
): string {
  const winner = selectHighestCleared(
    Object.entries(scores),
    ([, probability]) => probability,
    ([key]) => key,
    () => lowerThreshold,
  )
  return winner ? winner[0] : 'none'
}

/**
 * Turns a persisted Choice decision into what the classified item does. Only a bound candidate whose
 * own probability reaches its own row's lower threshold (the prompt version's default at the time of
 * the decision, never a later configuration) is a match; the unbound `none` option never produces a
 * row, so choosing it, a low-confidence answer or a missing row all select nothing. Failing closed
 * means a malformed or partial answer can never join an item to a story.
 *
 * With at most six criteria (five candidates plus `none`) and a lower threshold above 0.5, two bound
 * criteria cannot both clear it, so at most one row clears. The pick is still deterministic if an
 * out-of-band decision says otherwise: highest probability, then the smallest candidate key.
 */
export function selectStoryClusteringOutcome(
  results: readonly PersistedClassifierDecisionResult[],
): StoryClusteringOutcome {
  const winner = selectHighestCleared(
    results.filter(isStoryFamilyResult),
    result => result.probability,
    classifierDecisionResultKey,
    result => result.effectiveThresholds.lower,
  )
  return winner ? outcomeFor(winner) : { kind: 'none' }
}
