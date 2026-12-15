export type ClassifierDecisionBand = 'below-lower' | 'between' | 'at-or-above-upper'

export type ClassifierGoldenExpectation = {
  acceptableBands: readonly ClassifierDecisionBand[]
  rationale: string
}

export type ClassifierGoldenFixture = {
  id: string
  subjectKind: 'post' | 'rss-feed-item'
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
