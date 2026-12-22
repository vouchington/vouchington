type ClassifierDecisionBand = 'below-lower' | 'between' | 'at-or-above-upper'

type ClassifierGoldenExpectation = {
  acceptableBands: readonly ClassifierDecisionBand[]
  rationale: string
}

export type ClassifierGoldenFixture = {
  id: string
  subjectKind: 'post' | 'rss-feed-item'
  /** Headline the model reads; fixtures without one are seeded under a generic title. */
  title?: string
  state: string
  candidateSlate: 'production-post-classifier-catalog' | readonly string[]
  rationale: string
  expected: Readonly<Record<string, ClassifierGoldenExpectation>>
}

const negativeBands: readonly ClassifierDecisionBand[] = ['below-lower', 'between']
const positiveBands: readonly ClassifierDecisionBand[] = ['at-or-above-upper', 'between']

export function expectations(
  candidateKeys: readonly string[],
  positiveKeys: readonly string[],
  negativeRationale: string,
  positiveRationale: string,
): Readonly<Record<string, ClassifierGoldenExpectation>> {
  return Object.fromEntries(
    candidateKeys.map(key => [
      key,
      {
        acceptableBands: positiveKeys.includes(key) ? positiveBands : negativeBands,
        rationale: positiveKeys.includes(key) ? positiveRationale : negativeRationale,
      },
    ]),
  )
}

export const postClassifierKeys = [
  'self-promotion',
  'buying',
  'selling',
  'trade',
  'for-hire',
  'hiring',
  'political',
  'click-bait',
  'vague-post',
  'shit-post',
] as const

export const autotaggerCandidateSlate = [
  'Airline loyalty programs',
  'Airport lounges',
  'Home cooking',
  'Road trips',
] as const

/** Cases whose ID ends in `-holdout` are kept back to check thresholds chosen on the other cases. */
export function goldenPost(
  candidateKeys: readonly string[],
  {
    id,
    title,
    state,
    positives,
    rationale,
  }: { id: string; title?: string; state: string; positives: string[]; rationale: string },
): ClassifierGoldenFixture {
  return {
    id,
    subjectKind: 'post',
    candidateSlate:
      candidateKeys === postClassifierKeys ? 'production-post-classifier-catalog' : candidateKeys,
    ...(title === undefined ? {} : { title }),
    state,
    rationale,
    expected: expectations(candidateKeys, positives, rationale, rationale),
  }
}
