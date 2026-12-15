import assert from 'http-assert'
import type { ClassifierCandidateInput, ScoreCriterion } from './case-candidates.mts'
import type { DirectSource } from './case-source.mts'
import type { PlannedCase } from './run-types.mts'
import { storyChoiceOutputBudget, topicOutputBudget } from './topic-budget.mts'

type Snapshot = { title: string; body: string }

export type StoryChoiceCandidate = Snapshot & {
  key: string
  candidateKind?: 'story' | 'rss_feed_item'
  storyId?: string
  feedTitle?: string | null
  publishedAt?: string | null
  unavailable?: boolean
}

export type CaseInput = {
  evalSetId: string
  source: DirectSource | { kind: 'rss'; id: string }
  expectedLabels?: readonly string[]
  acceptableLabels?: readonly string[]
  forbiddenLabels?: readonly string[]
  priority: PlannedCase['priority']
  required: boolean
  candidates?: (ClassifierCandidateInput | StoryChoiceCandidate)[]
}

export type FrozenCandidateSnapshot = (StoryChoiceCandidate & {
  topicRole?: 'acceptable' | 'forbidden'
  candidateId?: string
  criteria?: ScoreCriterion[]
})[]

export type TopicCapture = (
  source: Exclude<CaseInput['source'], { kind: 'custom' }>,
) => Promise<{ topicId: string; name: string }[]>

export type StoryChoiceCapture = (rssFeedItemId: string) => Promise<{
  currentStoryId: string | null
  candidates: readonly StoryChoiceCandidate[]
  feedTitle: string | null
  publishedAt: string | null
} | null>

export type EvalCaseCaptures = {
  topics?: TopicCapture
  storyChoice?: StoryChoiceCapture
}

const VALID_CANDIDATE_KEY = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/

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

export async function freezeTopics(
  input: CaseInput,
  capture?: TopicCapture,
): Promise<{
  candidates: FrozenCandidateSnapshot
  expectedLabels: readonly string[]
}> {
  const { source, expectedLabels, acceptableLabels = [], forbiddenLabels = [] } = input
  assert(expectedLabels !== undefined, 400, 'Expected labels required')
  let candidates = input.candidates ?? []
  if (source.kind !== 'custom') {
    assert(!candidates.length, 400, 'Source topics are captured automatically')
    assert(capture, 400, 'Topic capture required')
    const topics = await capture(source)
    candidates = topics.map(({ topicId, name }) => ({ key: topicId, title: name, body: '' }))
  }
  assert(topicOutputBudget(candidates), 400, 'Topic selection exceeds the response budget')
  const keys = new Set(candidates.map(c => c.key))
  assert(
    keys.size &&
      keys.size === candidates.length &&
      candidates.every(c => VALID_CANDIDATE_KEY.test(c.key) && c.title.trim()),
    400,
    'Invalid topic candidates',
  )
  const labels = [...expectedLabels, ...acceptableLabels, ...forbiddenLabels]
  assert(
    new Set(labels).size === labels.length && labels.every(key => keys.has(key)),
    400,
    'Topic labels must be disjoint candidate IDs',
  )
  const acceptable = new Set(acceptableLabels)
  const forbidden = new Set(forbiddenLabels)
  return {
    candidates: candidates.map(({ key, title }) => ({
      key,
      title,
      body: '',
      topicRole: acceptable.has(key) ? 'acceptable' : forbidden.has(key) ? 'forbidden' : undefined,
    })),
    expectedLabels,
  }
}

export async function freezeStoryChoice(
  input: CaseInput,
  capture?: StoryChoiceCapture,
): Promise<{
  candidates: FrozenCandidateSnapshot
  expectedLabels: readonly string[]
  feedTitle?: string
  publishedAt?: string
}> {
  assert(input.source.kind !== 'post', 400, 'Story choice requires an RSS or custom source')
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
          VALID_CANDIDATE_KEY.test(c.key) &&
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
