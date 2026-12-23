import type { StoryPostCapture } from '@services/evals/story-post-case'
import type { EvalActor } from '@services/evals/authorization'
import { addEvalCase } from '@services/evals'
import { getPostStoryByPostId, getStoriesByIdBatch, getStoryItemSummaries } from '@services/stories'
import assert from 'http-assert'

export const captureStoryPost: StoryPostCapture = async source => {
  const storyId =
    source.kind === 'story'
      ? source.id.toLowerCase()
      : (await getPostStoryByPostId(source.id, { readOnly: false }))?.story_id
  assert(storyId, 409, 'Post is not linked to a story')
  const [stories, summaries] = await Promise.all([
    getStoriesByIdBatch([storyId]),
    getStoryItemSummaries(storyId),
  ])
  const story = stories[0]
  assert(story, 409, 'Story unavailable')
  assert(summaries.length > 0, 409, 'Story has no source articles to freeze')
  return {
    storyId,
    title: story.title ?? 'Untitled',
    publishedAt: story.published_at?.toISOString() ?? '',
    articles: summaries.map((item, i) => ({
      key: `article_${i + 1}`,
      title: item.title,
      body: item.summary,
    })),
  }
}

type StoryPostCaseInput = Omit<Parameters<typeof addEvalCase>[1], 'source'> & {
  source:
    | { kind: 'custom'; title: string; publishedAt?: string }
    | { kind: 'post'; id: string }
    | { kind: 'story'; id: string }
}

/** Freeze a live story or story post and its source article summaries after set authorization. */
export function addEvalCaseWithStoryPost(
  actor: EvalActor,
  input: StoryPostCaseInput,
  enqueue?: Parameters<typeof addEvalCase>[2],
) {
  return addEvalCase(actor, input, enqueue, undefined, captureStoryPost)
}
