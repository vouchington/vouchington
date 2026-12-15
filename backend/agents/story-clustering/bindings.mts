import { classifierCandidateKey } from '@agents/classifiers/bindings'
import { classifierChoiceKey, type ClassifierSafeText } from '@agents/classifiers/safe-content'
import type {
  ChoiceClassifierBinding,
  ChoiceClassifierCriterion,
  ClassifierDecisionCandidate,
} from '@agents/classifiers/types'
import { firstVisibleRssTextField } from '@modules/utils'
import type { StoryRunCandidate } from '@services/classifier-runs'
import type { ViewRssFeedItem } from '@services/rss-feed-items/types'
import {
  buildStoryClusteringFrozenChoice,
  STORY_CLUSTERING_NONE_KEY,
  STORY_CLUSTERING_QUESTION_ID,
  type FrozenStoryClusteringArticle,
  type FrozenStoryClusteringCandidate,
} from './frozen-choice.mts'

export {
  buildStoryClusteringFrozenChoice,
  STORY_CLUSTERING_NONE_KEY,
  STORY_CLUSTERING_QUESTION_ID,
  type FrozenStoryClusteringArticle,
  type FrozenStoryClusteringCandidate,
}

/** One reserved candidate and the item whose content stands in for it in the prompt. */
type StoryClusteringPromptCandidate = {
  candidate: StoryRunCandidate
  /** Null when the representative is gone: the block then carries only its structural lines. */
  item: ViewRssFeedItem | null
  /** The story's own `published_at`, used when no representative item is left to date it. */
  storyPublishedAt: Date | null
}

type StoryClusteringBindingsInput = {
  incomingItem: ViewRssFeedItem
  /** One entry per reserved candidate, in capture order; the decision must cover exactly these. */
  candidates: readonly StoryClusteringPromptCandidate[]
  /** The classifier's prompt template verbatim; a Choice question has no placeholder to fill. */
  promptTemplate: string
}

export type StoryClusteringBindings = {
  bindings: readonly [ChoiceClassifierBinding]
  state: ClassifierSafeText
}

function toDecisionCandidate(candidate: StoryRunCandidate): ClassifierDecisionCandidate {
  return candidate.kind === 'story'
    ? { candidateKind: 'story', storyId: candidate.storyId, storedCandidateId: null }
    : {
        candidateKind: 'rss_feed_item',
        rssFeedItemId: candidate.rssFeedItemId,
        storedCandidateId: null,
      }
}

function articleFromRssFeedItem(item: ViewRssFeedItem): FrozenStoryClusteringArticle {
  const description = firstVisibleRssTextField([
    item.data.description,
    item.data['media:description'],
  ])
  return {
    feedTitle: item.rss_feed.title || null,
    title: item.data.title || null,
    body: description || null,
    publishedAt: item.published_at.toISOString(),
  }
}

/**
 * Builds the one Choice binding and its state for a story-clustering decision: one bound criterion
 * per reserved candidate (an existing story's nearest member or a standalone item) plus the unbound
 * `none` criterion, and a state describing the incoming article followed by every candidate. Every
 * reserved candidate is rendered, with a structural-only block when its content is gone, because
 * the persisted decision must cover exactly the candidates the receipt reserved.
 */
export async function buildStoryClusteringBindings(
  input: StoryClusteringBindingsInput,
): Promise<StoryClusteringBindings> {
  const entries = input.candidates.map(entry => {
    const decisionCandidate = toDecisionCandidate(entry.candidate)
    const key = classifierChoiceKey(classifierCandidateKey(decisionCandidate))
    const article: FrozenStoryClusteringArticle = entry.item
      ? articleFromRssFeedItem(entry.item)
      : {
          feedTitle: null,
          title: null,
          body: null,
          publishedAt: entry.storyPublishedAt ? entry.storyPublishedAt.toISOString() : null,
        }
    return {
      decisionCandidate,
      frozen: {
        ...article,
        key,
        candidateKind: entry.candidate.kind,
        ...(entry.candidate.kind === 'story' ? { storyId: entry.candidate.storyId } : {}),
        ...(entry.item ? {} : { unavailable: true }),
      } satisfies FrozenStoryClusteringCandidate,
    }
  })
  const { state, question } = await buildStoryClusteringFrozenChoice({
    incoming: articleFromRssFeedItem(input.incomingItem),
    candidates: entries.map(entry => entry.frozen),
    promptTemplate: input.promptTemplate,
  })
  const criteria: ChoiceClassifierCriterion[] = entries.map((entry, index) => ({
    criterion: question.criteria[index]!,
    candidate: entry.decisionCandidate,
  }))
  criteria.push({ criterion: STORY_CLUSTERING_NONE_KEY, candidate: null })
  return {
    bindings: [
      {
        type: 'choice',
        questionId: STORY_CLUSTERING_QUESTION_ID,
        question: question.question,
        criteria,
      },
    ],
    state,
  }
}
