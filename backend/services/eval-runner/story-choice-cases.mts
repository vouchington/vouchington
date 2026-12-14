import { write } from '@data-stores/psql'
import { firstVisibleRssTextField } from '@modules/utils'
import { addEvalCase, type StoryChoiceCandidate } from '@services/evals'
import { getRssFeedItemsByIdBatch } from '@services/rss-feed-items/get-batch'
import type { ViewRssFeedItem } from '@services/rss-feed-items/types'
import {
  captureStoryClusteringEvalCandidates,
  readStoryClusteringRepresentatives,
} from '@services/stories'

function rssItemTitleAndBody(item: ViewRssFeedItem) {
  return {
    title: item.data.title ?? '',
    body: firstVisibleRssTextField([item.data.description, item.data['media:description']]),
    feedTitle: item.rss_feed.title || null,
    publishedAt: item.published_at.toISOString(),
  }
}

/** Capture the live clustering retrieval slate once at case creation for offline grading. */
export function addEvalCaseWithStoryCandidates(
  currentUserId: string,
  input: Parameters<typeof addEvalCase>[1],
  enqueue?: Parameters<typeof addEvalCase>[2],
) {
  return addEvalCase(currentUserId, input, enqueue, {
    storyChoice: async rssFeedItemId => {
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
      const items = await getRssFeedItemsByIdBatch(itemIds, { readOnly: false })
      const itemsById = new Map(items.flatMap(item => (item ? ([[item.id, item]] as const) : [])))
      const incoming = itemsById.get(rssFeedItemId)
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
    },
  })
}
