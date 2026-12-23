import assert from 'http-assert'
import { assertValidCandidateKeys } from './candidate-keys.mts'

const MAX_STORY_ARTICLES = 50

export type StoryPostCaptureResult = {
  storyId: string
  title: string
  publishedAt: string
  articles: Array<{ key: string; title: string; body: string }>
}

export type StoryPostCapture = (
  source: { kind: 'post'; id: string } | { kind: 'story'; id: string },
) => Promise<StoryPostCaptureResult>

type StoryPostCaseInput = {
  source:
    | { kind: 'custom'; title: string; publishedAt?: string; body?: string }
    | { kind: 'post' | 'rss' | 'story'; id: string }
  expectedLabels: readonly string[]
  acceptableLabels?: readonly string[]
  forbiddenLabels?: readonly string[]
  candidates?: { key: string; title: string; body: string }[]
}

export async function freezeStoryPost(
  input: StoryPostCaseInput,
  captureStoryPost?: StoryPostCapture,
) {
  const { source, expectedLabels, acceptableLabels = [], forbiddenLabels = [] } = input
  assert(
    source.kind !== 'rss',
    400,
    'Story post cases require a story, story post, or custom fixture',
  )
  assert(
    !expectedLabels.length && !acceptableLabels.length && !forbiddenLabels.length,
    400,
    'Story post cases do not use expected labels',
  )
  let captured: StoryPostCaptureResult | undefined
  let publishedAt = ''
  let articles = input.candidates ?? []
  if (source.kind === 'custom') {
    assert(
      source.body === undefined,
      400,
      'Story post custom fixtures use publishedAt instead of body',
    )
    publishedAt = source.publishedAt?.trim() ?? ''
    if (publishedAt) {
      assert(!Number.isNaN(Date.parse(publishedAt)), 400, 'Invalid story published timestamp')
    }
  } else if (source.kind === 'post' || source.kind === 'story') {
    assert(!articles.length, 400, 'Story source articles are captured automatically')
    assert(captureStoryPost, 400, 'Story capture required')
    captured = await captureStoryPost({ kind: source.kind, id: source.id })
    articles = captured.articles
  }
  assert(
    articles.length >= 1 && articles.length <= MAX_STORY_ARTICLES,
    400,
    `Story post cases require between 1 and ${MAX_STORY_ARTICLES} source articles`,
  )
  assertValidCandidateKeys(articles, 'Invalid story source articles')
  return {
    candidates: articles.map(({ key, title, body }) => ({ key, title, body })),
    captured,
    publishedAt,
  }
}
