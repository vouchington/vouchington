import type { CommunityAutomodHold } from '@services/communities/publications/automod-hold'
import type { Post } from '@services/posts'
import { sanitizeTitle, wrapExternalText } from '@vouchington/mcp-server/untrusted'

const SOURCE = 'post'
type Rating = NonNullable<Post['review_topic_ratings']>[number]

const sanitizedAll = <T,>(items: T[] | undefined, sanitize: (item: T) => Promise<T>) =>
  items && Promise.all(items.map(sanitize))

async function sanitizedRating(rating: Rating): Promise<Rating> {
  const { topic } = rating
  if (!topic) return rating
  const markdown = await wrapExternalText(topic.markdown, 'topic', 'topic_markdown')
  return {
    ...rating,
    topic: { ...topic, name: await sanitizeTitle(topic.name), markdown: markdown ?? '' },
  }
}

/** Sanitize every free-text field on the full moderation Post without projecting away its fields. */
async function sanitizedPostText(post: Post): Promise<Partial<Post>> {
  const [summary, clearanceReason, html, images, hashtags, categories, relatedTopics, ratings] =
    await Promise.all([
      wrapExternalText(post.ai_summary_markdown, SOURCE, 'ai_summary_markdown'),
      wrapExternalText(post.clearance_reason, SOURCE, 'clearance_reason'),
      post.html === undefined ? undefined : wrapExternalText(post.html, SOURCE, 'html'),
      sanitizedAll(post.images, async image => ({
        ...image,
        caption: await sanitizeTitle(image.caption),
      })),
      sanitizedAll(post.post_hashtags, async tag => ({
        ...tag,
        key: await sanitizeTitle(tag.key),
        display_token: await sanitizeTitle(tag.display_token),
      })),
      sanitizedAll(post.post_explicit_categories, async category =>
        category.type === 'topic'
          ? { ...category, topic_name: await sanitizeTitle(category.topic_name) }
          : { ...category, hashtag: await sanitizeTitle(category.hashtag) },
      ),
      sanitizedAll(post.post_related_topics, async topic => ({
        ...topic,
        name: await sanitizeTitle(topic.name),
      })),
      post.review_topic_ratings && Promise.all(post.review_topic_ratings.map(sanitizedRating)),
    ])
  return {
    ai_summary_markdown: summary ?? '',
    clearance_reason: clearanceReason,
    ...(html === undefined ? {} : { html: html ?? '' }),
    ...(images === undefined ? {} : { images }),
    ...(hashtags === undefined ? {} : { post_hashtags: hashtags }),
    ...(categories === undefined ? {} : { post_explicit_categories: categories }),
    ...(relatedTopics === undefined ? {} : { post_related_topics: relatedTopics }),
    ...(ratings === undefined ? {} : { review_topic_ratings: ratings }),
  }
}

/** Preserve typed experience values while fencing user-authored outcome and bonus text. */
async function sanitizedStructuredData(value: unknown): Promise<unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return value
  const data = value as Record<string, unknown>
  const outcome = typeof data.outcome_text === 'string' ? data.outcome_text : undefined
  const bonus = typeof data.bonus_requirements === 'string' ? data.bonus_requirements : undefined
  if (outcome === undefined && bonus === undefined) return value
  const [outcomeText, bonusRequirements] = await Promise.all([
    outcome === undefined ? undefined : wrapExternalText(outcome, SOURCE, 'outcome_text'),
    bonus === undefined ? undefined : wrapExternalText(bonus, SOURCE, 'bonus_requirements'),
  ])
  return {
    ...data,
    ...(outcome === undefined ? {} : { outcome_text: outcomeText }),
    ...(bonus === undefined ? {} : { bonus_requirements: bonusRequirements }),
  }
}

/** A rule's text is written by a community member, so it is fenced like the post's own text. */
export async function sanitizeAutomodHold(
  hold: CommunityAutomodHold | null,
): Promise<CommunityAutomodHold | null> {
  if (!hold) return null
  return {
    ...hold,
    rule_text: await wrapExternalText(hold.rule_text, 'community_rule', 'rule_text'),
  }
}

/** Keep the full Post contract; sanitize text rather than pruning data the moderator needs. */
export async function sanitizePendingPost(
  post: Post | null | undefined,
): Promise<Post | null | undefined> {
  if (!post) return post
  const [postText, structuredData] = await Promise.all([
    sanitizedPostText(post),
    sanitizedStructuredData(post.structured_data),
  ])
  const recommendation = post.topic_recommendation
  const recommendationText = recommendation
    ? {
        topic_recommendation: {
          ...recommendation,
          topic_title: await sanitizeTitle(recommendation.topic_title),
          topic_markdown: await wrapExternalText(
            recommendation.topic_markdown,
            'post',
            'topic_markdown',
          ),
          aliases: await Promise.all(recommendation.aliases.map(sanitizeTitle)),
          rejection_reason: await wrapExternalText(
            recommendation.rejection_reason,
            'post',
            'rejection_reason',
          ),
          approval_error_message: await wrapExternalText(
            recommendation.approval_error_message,
            'post',
            'approval_error_message',
          ),
        },
      }
    : {}
  return {
    ...post,
    ...postText,
    ...(structuredData !== post.structured_data ? { structured_data: structuredData } : {}),
    ...recommendationText,
  }
}
