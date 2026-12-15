import assert from 'http-assert'

export const CANDIDATE_KEY_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/
const MAX_STORY_ARTICLES = 50

export type StoryPostCaptureResult = {
  title: string
  publishedAt: string
  articles: Array<{ key: string; title: string; body: string }>
}

export type StoryPostCapture = (
  source: { kind: 'post'; id: string } | { kind: 'story'; id: string },
) => Promise<StoryPostCaptureResult>

type StoryPostCaseInput = {
  source:
    | { kind: 'custom'; title: string; body: string }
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
  let articles = input.candidates ?? []
  if (source.kind === 'custom') {
    if (source.body.trim()) {
      assert(
        !Number.isNaN(Date.parse(source.body.trim())),
        400,
        'Invalid story published timestamp',
      )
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
  const keys = new Set(articles.map(c => c.key))
  assert(
    keys.size === articles.length &&
      articles.every(c => CANDIDATE_KEY_PATTERN.test(c.key) && c.title.trim()),
    400,
    'Invalid story source articles',
  )
  return {
    candidates: articles.map(({ key, title, body }) => ({ key, title, body })),
    captured,
  }
}
