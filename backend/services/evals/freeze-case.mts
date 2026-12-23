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

type StoryPostCustomSource = {
  kind: 'custom'
  title: string
  publishedAt?: string
  body?: never
}

export type EvalCaseInput = {
  pilotPromptVersionId?: string
  evalSetId: string
  source:
    | DirectSource
    | StoryPostCustomSource
    | { kind: 'rss'; id: string }
    | { kind: 'story'; id: string }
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
  classifierPrimitive?: 'noul' | 'choice' | 'score',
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
  let customBody: string | undefined
  if (graderKind === 'story_post') {
    assert(input.expectedLabels !== undefined, 400, 'Expected labels required')
    expectedLabels = input.expectedLabels
    const frozen = await freezeStoryPost(
      {
        ...input,
        expectedLabels,
        candidates: input.candidates as { key: string; title: string; body: string }[] | undefined,
      },
      captureStoryPost,
    )
    candidates = frozen.candidates
    storyCapture = frozen.captured
    customBody = frozen.publishedAt
  } else {
    assert(
      input.source.kind !== 'custom' || typeof input.source.body === 'string',
      400,
      'Custom case source requires body',
    )
    customBody = input.source.kind === 'custom' ? input.source.body : undefined
    const narrowedSource = input.source as
      | DirectSource
      | { kind: 'rss'; id: string }
      | { kind: 'story'; id: string }
    if (graderKind === 'topics') {
      assert(input.expectedLabels !== undefined, 400, 'Expected labels required')
      expectedLabels = input.expectedLabels
      candidates = await freezeTopics(
        {
          ...input,
          source: narrowedSource,
          expectedLabels,
          candidates: input.candidates as
            | { key: string; title: string; body: string }[]
            | undefined,
        },
        capture,
      )
    } else if (graderKind === 'story_choice') {
      const frozen = await freezeStoryChoice(
        {
          ...input,
          source: narrowedSource,
          candidates: input.candidates as readonly StoryChoiceCandidate[] | undefined,
        },
        captureStoryChoice,
      )
      candidates = frozen.candidates
      expectedLabels = frozen.expectedLabels
      feedTitle = frozen.feedTitle
      publishedAt = frozen.publishedAt
    } else {
      assert(input.expectedLabels !== undefined, 400, 'Expected labels required')
      expectedLabels = input.expectedLabels
      candidates = freezeClassifierCandidates(
        (input.candidates ?? []) as ClassifierCandidateInput[],
        classifierPrimitive,
      )
    }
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
            kind: 'story' as const,
            id: storyCapture!.storyId,
            title: storyCapture!.title,
            body: storyCapture!.publishedAt,
          }
        : input.source.kind === 'custom'
          ? {
              kind: 'custom' as const,
              title: input.source.title,
              body: customBody!,
            }
          : input.source
  return { candidates, expectedLabels, source, storyCapture }
}
