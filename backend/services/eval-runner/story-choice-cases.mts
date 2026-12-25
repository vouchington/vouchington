import type { EvalActor } from '@services/evals/authorization'
import { write } from '@data-stores/psql'
import { addEvalCase } from '@services/evals'
import type { StoryChoiceCandidate, StoryChoiceCapture } from '@services/evals/freeze-candidates'
import {
  getRssFeedItemClassifierContent,
  type RssFeedItemClassifierContent,
} from '@services/rss-feed-items/get-classifier-content'
import {
  captureStoryClusteringEvalCandidates,
  readStoryClusteringRepresentatives,
} from '@services/stories'

function rssItemTitleAndBody(item: RssFeedItemClassifierContent) {
  return {
    title: item.data.title ?? '',
    body: item.data.description ?? '',
    feedTitle: item.rss_feed.title || null,
    publishedAt: item.published_at.toISOString(),
  }
}

export const captureStoryCandidates: StoryChoiceCapture = async rssFeedItemId => {
  const captured = await captureStoryClusteringEvalCandidates(write, rssFeedItemId)
  if (!captured) return null
  const representatives =
    captured.candidates.length > 0
      ? await readStoryClusteringRepresentatives(
          { postId: null, rssFeedItemId },
          captured.candidates,
          write,
        )
      : []
  const itemIds = [
    rssFeedItemId,
    ...representatives.flatMap(rep => (rep.rssFeedItemId ? [rep.rssFeedItemId] : [])),
  ]
  const itemsById = await getRssFeedItemClassifierContent(itemIds, { readOnly: false })
  const incoming = itemsById.get(rssFeedItemId.toLowerCase())
  if (!incoming) return null
  const incomingFields = rssItemTitleAndBody(incoming)
  const candidates: StoryChoiceCandidate[] = representatives.map(
    ({ candidate, rssFeedItemId: repItemId, storyPublishedAt }) => {
      const key =
        candidate.kind === 'story'
          ? `story:${candidate.storyId}`
          : `rss_feed_item:${candidate.rssFeedItemId}`
      const item = repItemId ? itemsById.get(repItemId) : undefined
      if (!item) {
        return {
          key,
          title: '',
          body: '',
          candidateKind: candidate.kind,
          ...(candidate.kind === 'story' ? { storyId: candidate.storyId } : {}),
          feedTitle: null,
          publishedAt: storyPublishedAt ? storyPublishedAt.toISOString() : null,
          unavailable: true,
        }
      }
      return {
        key,
        ...rssItemTitleAndBody(item),
        candidateKind: candidate.kind,
        ...(candidate.kind === 'story' ? { storyId: candidate.storyId } : {}),
      }
    },
  )
  return {
    currentStoryId: captured.currentStoryId,
    candidates,
    feedTitle: incomingFields.feedTitle,
    publishedAt: incomingFields.publishedAt,
  }
}

/** Capture the live clustering retrieval slate once at case creation for offline grading. */
export function addEvalCaseWithStoryCandidates(
  actor: EvalActor,
  input: Parameters<typeof addEvalCase>[1],
  enqueue?: Parameters<typeof addEvalCase>[2],
) {
  return addEvalCase(actor, input, enqueue, undefined, undefined, captureStoryCandidates)
}
