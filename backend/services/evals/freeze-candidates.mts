import type { CommunityRuleQuestion } from '@voucha/types/entities/community-moderation-classifier'
import assert from 'http-assert'
import type { ScoreCriterion } from './case-candidates.mts'
import type { DirectSource } from './case-source.mts'
import type { PlannedCase } from './run-types.mts'
import { CANDIDATE_KEY_PATTERN } from './candidate-keys.mts'
import { storyChoiceOutputBudget } from './topic-budget.mts'

type Snapshot = { title: string; body: string }

export type StoryChoiceCandidate = Snapshot & {
  key: string
  candidateKind?: 'story' | 'rss_feed_item'
  storyId?: string
  feedTitle?: string | null
  publishedAt?: string | null
  unavailable?: boolean
}

type StoryChoiceInput = {
  evalSetId: string
  source: DirectSource | { kind: 'rss'; id: string } | { kind: 'story'; id: string }
  expectedLabels?: readonly string[]
  priority: PlannedCase['priority']
  required: boolean
  candidates?: readonly StoryChoiceCandidate[]
}

export type FrozenCandidateSnapshot = (StoryChoiceCandidate & {
  acceptableBands?: readonly ('below-lower' | 'between' | 'at-or-above-upper')[]
  syntheticTopicSlug?: string
  topicType?: string
  topicRole?: 'acceptable' | 'forbidden'
  candidateId?: string
  criteria?: ScoreCriterion[]
  ruleQuestion?: CommunityRuleQuestion
})[]

export type StoryChoiceCapture = (rssFeedItemId: string) => Promise<{
  currentStoryId: string | null
  candidates: readonly StoryChoiceCandidate[]
  feedTitle: string | null
  publishedAt: string | null
} | null>

export function validateStoryChoiceExpected(
  expectedLabels: readonly string[],
  candidateKeys: ReadonlySet<string>,
) {
  assert(
    expectedLabels.length === 1 &&
      (expectedLabels[0] === 'none' || candidateKeys.has(expectedLabels[0]!)),
    400,
    'Expected label must be none or a frozen candidate key',
  )
}

export async function freezeStoryChoice(
  input: StoryChoiceInput,
  capture?: StoryChoiceCapture,
): Promise<{
  candidates: FrozenCandidateSnapshot
  expectedLabels: readonly string[]
  feedTitle?: string
  publishedAt?: string
}> {
  assert(
    input.source.kind === 'rss' || input.source.kind === 'custom',
    400,
    'Story choice requires an RSS or custom source',
  )
  let rawCandidates: readonly StoryChoiceCandidate[]
  let expectedLabels = input.expectedLabels
  let currentStoryId: string | null = null
  let feedTitle: string | undefined
  let publishedAt: string | undefined
  if (input.source.kind === 'rss') {
    assert(!input.candidates?.length, 400, 'Source story candidates are captured automatically')
    assert(capture, 400, 'Story candidate capture required')
    const captured = await capture(input.source.id)
    assert(captured, 409, 'RSS source unavailable for story clustering')
    rawCandidates = captured.candidates
    currentStoryId = captured.currentStoryId
    feedTitle = captured.feedTitle ?? undefined
    publishedAt = captured.publishedAt ?? undefined
  } else {
    assert(expectedLabels !== undefined, 400, 'Expected label required')
    rawCandidates = input.candidates ?? []
  }
  assert(rawCandidates.length > 0, 400, 'Story choice requires at least one candidate')
  assert(
    storyChoiceOutputBudget(rawCandidates),
    400,
    'Story choice selection exceeds the response budget',
  )
  const keys = new Set(rawCandidates.map(c => c.key))
  if (expectedLabels === undefined) {
    if (currentStoryId) {
      const defaultKey = `story:${currentStoryId}`
      assert(
        keys.has(defaultKey),
        400,
        'Current story is not in captured candidates; pass expectedLabels explicitly',
      )
      expectedLabels = [defaultKey]
    } else {
      expectedLabels = ['none']
    }
  }
  assert(
    keys.size === rawCandidates.length &&
      rawCandidates.every(
        c =>
          c.key !== 'none' &&
          CANDIDATE_KEY_PATTERN.test(c.key) &&
          (input.source.kind === 'rss' ||
            c.unavailable === true ||
            Boolean(c.title.trim() || c.body.trim() || c.feedTitle?.trim())),
      ),
    400,
    'Invalid story choice candidates',
  )
  validateStoryChoiceExpected(expectedLabels, keys)
  return {
    candidates: rawCandidates.map(c => ({
      key: c.key,
      title: c.title,
      body: c.body,
      ...(c.candidateKind ? { candidateKind: c.candidateKind } : {}),
      ...(c.storyId ? { storyId: c.storyId } : {}),
      ...(c.feedTitle !== undefined ? { feedTitle: c.feedTitle } : {}),
      ...(c.publishedAt !== undefined ? { publishedAt: c.publishedAt } : {}),
      ...(c.unavailable ? { unavailable: true } : {}),
    })),
    expectedLabels,
    feedTitle,
    publishedAt,
  }
}
