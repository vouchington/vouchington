import {
  classifierChoiceKey,
  classifierStructuralText,
  isClassifierChoiceKey,
  joinClassifierSafeText,
  renderClassifierChoiceQuestion,
  sanitizeClassifierExternalContentParts,
  type ClassifierChoiceKey,
  type ClassifierExternalContentPart,
  type ClassifierSafeText,
} from '@agents/classifiers/safe-content'

/** The single Choice question one story-clustering decision asks: one call, one question. */
export const STORY_CLUSTERING_QUESTION_ID = 'story-clustering'

/**
 * The criterion for "belongs to none of the labeled candidates". It is never bound to a candidate
 * and never produces a result row, so the selection infers it by the absence of a qualifying one.
 */
export const STORY_CLUSTERING_NONE_KEY = classifierChoiceKey('none')

export type FrozenStoryClusteringArticle = {
  title: string | null
  body: string | null
  feedTitle: string | null
  publishedAt: string | null
}

export type FrozenStoryClusteringCandidate = FrozenStoryClusteringArticle & {
  key: string
  candidateKind?: 'story' | 'rss_feed_item'
  storyId?: string
  unavailable?: boolean
}

function structuralBlock(lines: readonly string[]): ClassifierSafeText {
  return classifierStructuralText(lines.map(line => `${line}\n`).join(''))
}

async function sanitizedArticleContent(
  article: Pick<FrozenStoryClusteringArticle, 'feedTitle' | 'title' | 'body'>,
): Promise<ClassifierSafeText> {
  const parts: (ClassifierExternalContentPart | null)[] = [
    article.feedTitle ? { content: article.feedTitle, isTitle: true } : null,
    article.title ? { content: article.title, isTitle: true } : null,
    article.body ? { content: article.body, isRssHtml: true } : null,
  ]
  return sanitizeClassifierExternalContentParts(
    parts.filter((part): part is ClassifierExternalContentPart => part !== null),
    '\n',
    { source: 'rss_feed_item', contentType: 'article' },
  )
}

async function describeIncomingArticle(
  article: FrozenStoryClusteringArticle,
): Promise<ClassifierSafeText> {
  const lines = ['Incoming article']
  if (article.publishedAt) lines.push(`Published: ${article.publishedAt}`)
  return joinClassifierSafeText(
    [structuralBlock(lines), await sanitizedArticleContent(article)],
    '',
  )
}

async function describeFrozenCandidate(
  candidate: FrozenStoryClusteringCandidate,
): Promise<ClassifierSafeText> {
  const lines = [`Candidate key: ${candidate.key}`]
  if (candidate.publishedAt) lines.push(`Published: ${candidate.publishedAt}`)
  if (candidate.candidateKind === 'story' && candidate.storyId) {
    lines.push(`Existing story: ${candidate.storyId}`)
  }
  if (candidate.unavailable) {
    lines.push('Content unavailable')
    return structuralBlock(lines)
  }
  return joinClassifierSafeText(
    [structuralBlock(lines), await sanitizedArticleContent(candidate)],
    '',
  )
}

/**
 * Pure story-clustering Choice renderer shared by production runs and frozen eval snapshots so
 * eval inputs match production byte-for-byte without touching live tables.
 */
export async function buildStoryClusteringFrozenChoice(input: {
  incoming: FrozenStoryClusteringArticle
  candidates: readonly FrozenStoryClusteringCandidate[]
  promptTemplate: string
}): Promise<{
  state: ClassifierSafeText
  question: {
    id: typeof STORY_CLUSTERING_QUESTION_ID
    type: 'choice'
    question: ClassifierSafeText
    criteria: readonly ClassifierChoiceKey[]
  }
}> {
  if (input.candidates.length === 0) {
    throw new Error('Story clustering requires at least one candidate to build a Choice decision')
  }
  const seenKeys = new Set<string>()
  const criteria: ClassifierChoiceKey[] = []
  for (const candidate of input.candidates) {
    if (
      !isClassifierChoiceKey(candidate.key) ||
      candidate.key === STORY_CLUSTERING_NONE_KEY ||
      seenKeys.has(candidate.key)
    ) {
      throw new TypeError(`Invalid story clustering candidate key: ${candidate.key}`)
    }
    seenKeys.add(candidate.key)
    criteria.push(classifierChoiceKey(candidate.key))
  }
  criteria.push(STORY_CLUSTERING_NONE_KEY)
  const question = renderClassifierChoiceQuestion(input.promptTemplate)
  const [incomingBlock, ...candidateBlocks] = await Promise.all([
    describeIncomingArticle(input.incoming),
    ...input.candidates.map(describeFrozenCandidate),
  ])
  return {
    state: joinClassifierSafeText([incomingBlock!, ...candidateBlocks], '\n\n---\n\n'),
    question: {
      id: STORY_CLUSTERING_QUESTION_ID,
      type: 'choice',
      question,
      criteria,
    },
  }
}
