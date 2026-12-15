import assert from 'http-assert'
import { freezeClassifierCandidates, type ClassifierCandidateInput } from './case-candidates.mts'
import { loadRssInput, type DirectSource } from './case-source.mts'
import {
  freezeStoryChoice,
  type FrozenCandidateSnapshot,
  type StoryChoiceCandidate,
  type StoryChoiceCapture,
} from './freeze-candidates.mts'
import type { PlannedCase } from './run-types.mts'
import {
  freezeStoryPost,
  type StoryPostCapture,
  type StoryPostCaptureResult,
} from './story-post-case.mts'
import { freezeTopics, type TopicCapture } from './topic-case.mts'

export type EvalCaseInput = {
  evalSetId: string
  source: DirectSource | { kind: 'rss'; id: string } | { kind: 'story'; id: string }
  expectedLabels?: readonly string[]
  acceptableLabels?: readonly string[]
  forbiddenLabels?: readonly string[]
  priority: PlannedCase['priority']
  required: boolean
  candidates?: (ClassifierCandidateInput | StoryChoiceCandidate)[]
}

/** Capture and freeze the candidate slate and source metadata according to the eval set grader. */
export async function freezeEvalCase(
  graderKind: string,
  input: EvalCaseInput,
  capture?: TopicCapture,
  captureStoryPost?: StoryPostCapture,
  captureStoryChoice?: StoryChoiceCapture,
) {
  assert(
    graderKind === 'story_post' || input.source.kind !== 'story',
    400,
    'Story sources require a story_post eval set',
  )
  let candidates: FrozenCandidateSnapshot
  let expectedLabels: readonly string[]
  let storyCapture: StoryPostCaptureResult | undefined
  let feedTitle: string | undefined
  let publishedAt: string | undefined
  if (graderKind === 'topics' || graderKind === 'story_post') {
    assert(input.expectedLabels !== undefined, 400, 'Expected labels required')
    expectedLabels = input.expectedLabels
    const typed = {
      ...input,
      expectedLabels,
      candidates: input.candidates as { key: string; title: string; body: string }[] | undefined,
    }
    if (graderKind === 'topics') {
      candidates = await freezeTopics(typed, capture)
    } else {
      const frozen = await freezeStoryPost(typed, captureStoryPost)
      candidates = frozen.candidates
      storyCapture = frozen.captured
    }
  } else if (graderKind === 'story_choice') {
    const frozen = await freezeStoryChoice(
      { ...input, candidates: input.candidates as readonly StoryChoiceCandidate[] | undefined },
      captureStoryChoice,
    )
    candidates = frozen.candidates
    expectedLabels = frozen.expectedLabels
    feedTitle = frozen.feedTitle
    publishedAt = frozen.publishedAt
  } else {
    assert(input.expectedLabels !== undefined, 400, 'Expected labels required')
    expectedLabels = input.expectedLabels
    candidates = freezeClassifierCandidates((input.candidates ?? []) as ClassifierCandidateInput[])
  }
  const source =
    input.source.kind === 'rss'
      ? await loadRssInput(input.source.id, {
          storyChoice: graderKind === 'story_choice',
          feedTitle,
          publishedAt,
        })
      : input.source.kind === 'story'
        ? {
            kind: 'custom' as const,
            title: storyCapture!.title,
            body: storyCapture!.publishedAt,
          }
        : input.source
  return { candidates, expectedLabels, source, storyCapture }
}
